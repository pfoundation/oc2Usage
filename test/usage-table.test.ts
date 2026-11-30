import { describe, expect, test } from "bun:test";
import { emptySnapshot } from "../src/format.ts";
import {
  buildUsageTable,
  nextUsageView,
  usageDialogSize,
  usageTableLayout,
  usageTableViewportHeight,
} from "../src/usage-table.ts";
import { USAGE_CARDS } from "../src/usage-providers.ts";

const RESET = "2026-12-01T00:00:00Z";

describe("buildUsageTable", () => {
  test("maps providers and scoped windows into canonical columns", () => {
    const snapshot = {
      ...emptySnapshot(),
      grok: {
        status: "ok",
        weekly: { percent: 3, resetsAt: RESET },
      },
      go: {
        status: "ok",
        rolling: { percent: 10, resetsAt: RESET },
        weekly: { percent: 20, resetsAt: RESET },
        monthly: { percent: 40, resetsAt: RESET },
      },
      anthropic: {
        status: "ok",
        rolling: { percent: 8, resetsAt: RESET },
        weekly: { percent: 28, resetsAt: RESET },
        monthly: { percent: 5, resetsAt: RESET },
        scoped: [{ label: "Fable", percent: 54, resetsAt: RESET }],
      },
      kimiCn: { status: "missing" },
    };

    const model = buildUsageTable(USAGE_CARDS, snapshot);
    expect(model.columns).toEqual(["weekly", "rolling", "monthly"]);
    expect(model.rows.map((row) => row.label)).toEqual([
      "Grok",
      "OpenCode Go",
      "Anthropic",
      "Fable",
      "extra",
      "Meta",
      "OpenAI",
      "Kimi (kimi.ai)",
    ]);
    expect(model.rows[0].cells.weekly?.percent).toBe(3);
    expect(model.rows[1].cells.rolling?.percent).toBe(10);
    expect(model.rows[1].cells.monthly?.percent).toBe(40);
    expect(model.rows[2].cells.monthly).toBeUndefined();
    expect(model.rows[3].cells.weekly?.percent).toBe(54);
    expect(model.rows[4].cells.monthly?.percent).toBe(5);
  });

  test("maps percent-only providers by their label", () => {
    const snapshot = {
      ...emptySnapshot(),
      grok: { status: "ok", percent: 12, label: "5h" },
    };
    const model = buildUsageTable(USAGE_CARDS, snapshot);
    expect(model.columns).toEqual(["rolling"]);
    expect(model.rows[0].cells.rolling?.percent).toBe(12);
  });

  test("preserves percent-only aliases and unmatched labels", () => {
    const weekly = buildUsageTable(USAGE_CARDS, {
      ...emptySnapshot(),
      go: { status: "ok", percent: 72, label: "7d" },
    });
    expect(
      weekly.rows.find((row) => row.label === "OpenCode Go")?.cells.weekly
        ?.percent,
    ).toBe(72);

    const monthly = buildUsageTable(USAGE_CARDS, {
      ...emptySnapshot(),
      go: { status: "ok", percent: 73, label: "30d" },
    });
    expect(
      monthly.rows.find((row) => row.label === "OpenCode Go")?.cells.monthly
        ?.percent,
    ).toBe(73);

    const fallback = buildUsageTable(USAGE_CARDS, {
      ...emptySnapshot(),
      grok: { status: "ok", percent: 12 },
      anthropic: { status: "ok", percent: 42, label: "Fable" },
    });
    expect(fallback.columns).toContain("other");
    const fable = fallback.rows.find((row) => row.label === "Fable");
    const unlabeled = fallback.rows.find((row) => row.label === "usage");
    expect(fable?.cells.other?.percent).toBe(42);
    expect(unlabeled?.cells.other?.percent).toBe(12);
  });

  test("keeps stale errors, payg, and pending states visible", () => {
    const snapshot = {
      ...emptySnapshot(),
      grok: {
        status: "error",
        error: "timeout",
        rolling: { percent: 80, resetsAt: RESET },
      },
      anthropic: { status: "ok", product: "Claude" },
      meta: { status: "pending" },
    };
    const model = buildUsageTable(USAGE_CARDS, snapshot);
    const grok = model.rows.find((row) => row.label === "Grok");
    const anthropic = model.rows.find((row) => row.label === "Anthropic");
    const meta = model.rows.find((row) => row.label === "Meta");
    expect(anthropic?.product).toBe("Claude");
    expect(grok?.failed).toBe(true);
    expect(grok?.message).toBe("timeout");
    expect(grok?.cells.rolling?.percent).toBe(80);
    expect(anthropic?.message).toContain("pay-as-you-go");
    expect(meta?.message).toBe("loading");
  });

  test("prunes columns unused by every visible provider", () => {
    const snapshot = {
      ...emptySnapshot(),
      go: { status: "ok", monthly: { percent: 40, resetsAt: RESET } },
    };
    expect(buildUsageTable(USAGE_CARDS, snapshot).columns).toEqual(["monthly"]);
  });
});

describe("table layout and view selection", () => {
  test("uses inline resets whenever the intact usage unit fits", () => {
    expect(usageTableLayout(116, 4).mode).toBe("inline");
    expect(usageTableLayout(88, 3).mode).toBe("inline");
  });

  test("stacks resets before falling back to cards", () => {
    expect(usageTableLayout(88, 4).mode).toBe("stacked");
    expect(usageTableLayout(76, 3).mode).toBe("stacked");
    expect(usageTableLayout(76, 4).mode).toBe("cards");
  });

  test("chooses dialog size from active column count", () => {
    expect(usageDialogSize(0)).toBe("medium");
    expect(usageDialogSize(1)).toBe("medium");
    expect(usageDialogSize(2)).toBe("large");
    expect(usageDialogSize(3)).toBe("large");
    expect(usageDialogSize(4)).toBe("xlarge");
  });

  test("reserves space for the table header and rule", () => {
    expect(usageTableViewportHeight(30)).toBe(20);
  });

  test("toggles between table and cards", () => {
    expect(nextUsageView("table")).toBe("cards");
    expect(nextUsageView("cards")).toBe("table");
  });
});
