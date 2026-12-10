import { describe, expect, test } from "bun:test";
import {
  bundleRequires,
  unprovidedRequires,
} from "../scripts/check-gui-bundle.ts";
import {
  emptySnapshot,
  mergeSnapshot,
  PAYG_MESSAGE,
  type Snapshot,
} from "../src/format.ts";
import { pillTone, pillView } from "../src/gui/pill.ts";
import { SIDECAR, usageServerID } from "../src/gui/source.ts";

const NOW = Date.parse("2026-09-01T12:00:00.000Z");
const HOUR = 3_600_000;
const at = (ms: number) => new Date(NOW + ms).toISOString();

function snapshot(patch: Partial<Snapshot>): Snapshot {
  return {
    ...emptySnapshot(),
    fetchedAt: at(-60_000),
    ...patch,
  };
}

describe("pillTone", () => {
  test("follows the TUI thresholds", () => {
    expect(pillTone(undefined)).toBeUndefined();
    expect(pillTone(0)).toBeUndefined();
    expect(pillTone(69)).toBeUndefined();
    expect(pillTone(70)).toBe("warning");
    expect(pillTone(89)).toBe("warning");
    expect(pillTone(90)).toBe("danger");
    expect(pillTone(100)).toBe("danger");
  });
});

describe("pillView", () => {
  const anthropic = {
    status: "ok",
    product: "Claude",
    rolling: { percent: 8, resetsAt: at(3 * HOUR) },
    weekly: { percent: 72, resetsAt: at(50 * HOUR) },
    scoped: [{ label: "Fable", percent: 40, resetsAt: at(50 * HOUR) }],
  };

  test("is the footer chip text, colored by the highest window", () => {
    const view = pillView(
      snapshot({ anthropic }),
      "anthropic",
      "claude-opus-5-5",
      NOW,
    );
    expect(view?.label).toBe("claude 8/72%");
    expect(view?.tone).toBe("warning");
    expect(view?.title).toBe("Anthropic · Claude");
  });

  test("uses the Fable week for a Fable session, as the TUI does", () => {
    const view = pillView(
      snapshot({ anthropic }),
      "anthropic",
      "claude-fable-5-2",
      NOW,
    );
    expect(view?.label).toBe("claude 8/40%");
    expect(view?.tone).toBeUndefined();
  });

  test("lists every reported window with its reset", () => {
    const view = pillView(snapshot({ anthropic }), "anthropic", undefined, NOW);
    expect(view?.rows).toEqual([
      {
        id: "rolling:5h",
        label: "5h 8%",
        detail: "resets 3h",
        tone: undefined,
      },
      {
        id: "weekly:week",
        label: "week 72%",
        detail: "resets 2d",
        tone: "warning",
      },
      {
        id: "scoped:Fable",
        label: "Fable 40%",
        detail: "resets 2d",
        tone: undefined,
      },
    ]);
  });

  test("row ids are unique", () => {
    const view = pillView(snapshot({ anthropic }), "anthropic", undefined, NOW);
    const ids = view?.rows.map((row) => row.id) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("hidden for untracked providers and providers without usage", () => {
    const snap = snapshot({ anthropic });
    expect(pillView(snap, undefined, undefined, NOW)).toBeUndefined();
    expect(pillView(snap, "openrouter", "x", NOW)).toBeUndefined();
    expect(pillView(snap, "xai", "grok-4", NOW)).toBeUndefined();
  });

  test("pay-as-you-go keys show payg", () => {
    const view = pillView(
      snapshot({ openai: { status: "ok", product: "ChatGPT" } }),
      "openai",
      "gpt-5",
      NOW,
    );
    expect(view?.label).toBe("openai payg");
    expect(view?.tone).toBeUndefined();
    expect(view?.title).toBe("OpenAI · ChatGPT");
    expect(view?.rows).toEqual([{ id: "payg", label: PAYG_MESSAGE }]);
  });

  test("a failed fetch without usage is a danger pill with the error", () => {
    const view = pillView(
      snapshot({ go: { status: "error", error: "HTTP 401" } }),
      "opencode-go",
      "glm",
      NOW,
    );
    expect(view?.label).toBe("go !");
    expect(view?.tone).toBe("danger");
    expect(view?.rows).toEqual([
      { id: "error", label: "HTTP 401", tone: "danger" },
    ]);
  });

  test("marks a stale snapshot in the title", () => {
    const view = pillView(
      snapshot({ anthropic, fetchedAt: at(-11 * 60_000) }),
      "anthropic",
      undefined,
      NOW,
    );
    expect(view?.title).toBe("Anthropic · Claude · stale");
  });
});

describe("mergeSnapshot", () => {
  test("keeps the last good provider values when a refresh fails", () => {
    const good = snapshot({
      grok: { status: "ok", weekly: { percent: 30 } },
      fetchedAt: at(-HOUR),
    });
    const failed = snapshot({
      grok: { status: "error", error: "timeout" },
      go: { status: "ok", rolling: { percent: 5 } },
      fetchedAt: at(0),
    });
    const merged = mergeSnapshot(good, failed);
    expect(merged.grok).toEqual(good.grok);
    expect(merged.go).toEqual(failed.go);
    expect(merged.fetchedAt).toBe(at(0));
  });

  test("keeps the previous fetch time when the next has none", () => {
    const merged = mergeSnapshot(
      snapshot({ fetchedAt: at(0) }),
      emptySnapshot(),
    );
    expect(merged.fetchedAt).toBe(at(0));
  });
});

describe("check-gui-bundle", () => {
  const code = [
    'const a=require("solid-js/web"),b=require("@opencode/plugin/gui");',
    "const c=require('@opentui/core');",
    'require("node:fs");require("solid-js/web");',
  ].join("\n");

  test("lists each required module once", () => {
    expect(bundleRequires(code)).toEqual([
      "@opencode/plugin/gui",
      "@opentui/core",
      "node:fs",
      "solid-js/web",
    ]);
  });

  test("flags modules the desktop app does not provide", () => {
    expect(unprovidedRequires(code)).toEqual(["@opentui/core", "node:fs"]);
  });
});

describe("usageServerID", () => {
  const remote = "http://10.0.0.5:4096";

  test("the desktop app's own server answers for its sessions and Home", () => {
    expect(usageServerID(undefined, undefined)).toBe(SIDECAR);
    expect(usageServerID(SIDECAR, undefined)).toBe(SIDECAR);
    expect(usageServerID(SIDECAR, false)).toBe(SIDECAR);
  });

  test("a remote session reads its own server's usage", () => {
    expect(usageServerID(remote, true)).toBe(remote);
  });

  test("a remote server stays selected while it loads", () => {
    expect(usageServerID(remote, undefined)).toBe(remote);
  });

  test("falls back to the desktop app's server when the remote never answered", () => {
    expect(usageServerID(remote, false)).toBe(SIDECAR);
  });
});
