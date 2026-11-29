import { describe, expect, test } from "bun:test";
import { loadKimiProvider } from "../src/index.ts";
import {
  asSnapshot,
  emptySnapshot,
  formatCompact,
  formatDetail,
  formatFooter,
  isProviderVisible,
  KIMI_WINDOW_LABELS,
  mergeProvider,
  providerWindows,
  usageKindFromProviderID,
} from "../src/format.ts";
import {
  kimiConnectionError,
  KIMI_CN_USAGE_URL,
  KIMI_ENV_ERROR,
  KIMI_GLOBAL_USAGE_URL,
  parseKimi,
} from "../src/providers.ts";

const RESET_5H = "2026-11-20T03:25:39Z";
const RESET_WEEK = "2026-11-27T03:25:39Z";
const RESET_MONTH = "2026-12-19T00:00:00Z";

describe("parseKimi", () => {
  test("parses ratio windows and numeric strings", () => {
    const kimi = parseKimi(200, {
      usages: {
        limit_5h: { used_ratio: 0.3982, reset_time: RESET_5H },
        limit_7d: { used_ratio: "0.2", reset_time: RESET_WEEK },
        limit_month_code: { used_ratio: 0.3621, reset_time: RESET_MONTH },
        limit_month_total: {
          used_ratio: 0.99,
          reset_time: "2026-12-20T00:00:00Z",
        },
      },
    });

    expect(kimi.status).toBe("ok");
    expect(kimi.rolling).toEqual({
      status: "ok",
      percent: 39.82,
      resetsAt: RESET_5H,
    });
    expect(kimi.weekly).toEqual({
      status: "ok",
      percent: 20,
      resetsAt: RESET_WEEK,
    });
    expect(kimi.monthly).toEqual({
      status: "ok",
      percent: 36.21,
      resetsAt: RESET_MONTH,
    });
    expect(kimi.percent).toBe(39.82);
    expect(kimi.label).toBe("5h");
    expect(kimi.resetsAt).toBe(RESET_5H);
    expect(kimi.scoped).toBeUndefined();
  });

  test("parses the wrapped camelCase envelope", () => {
    const kimi = parseKimi(200, {
      code: 0,
      data: {
        kind: "ok",
        quota: {
          usages: {
            limit5h: { usedRatio: 0.05, resetAt: RESET_5H },
            limit7d: { usedRatio: 0.25, resetAt: RESET_WEEK },
            limitMonthTotal: { usedRatio: 0.5, resetAt: RESET_MONTH },
          },
        },
      },
    });

    expect(kimi.rolling?.percent).toBe(5);
    expect(kimi.weekly?.percent).toBe(25);
    expect(kimi.monthly?.percent).toBe(50);
    expect(kimi.monthly?.resetsAt).toBe(RESET_MONTH);
  });

  test("uses duration-selected legacy counters when summaries are absent", () => {
    const kimi = parseKimi(200, {
      usage: {
        limit: "100",
        used: "85",
        remaining: "15",
        resetTime: RESET_WEEK,
      },
      limits: [
        {
          window: { duration: 60, timeUnit: "TIME_UNIT_MINUTE" },
          detail: {
            limit: "100",
            used: "70",
            remaining: "30",
            resetTime: "ignored",
          },
        },
        {
          window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" },
          detail: {
            limit: "100",
            used: "8",
            remaining: "92",
            resetTime: RESET_5H,
          },
        },
      ],
    });

    expect(kimi.rolling).toEqual({
      status: "ok",
      percent: 8,
      resetsAt: RESET_5H,
    });
    expect(kimi.weekly).toEqual({
      status: "ok",
      percent: 85,
      resetsAt: RESET_WEEK,
    });
  });

  test("replaces stuck zero ratios with matching nonzero counters", () => {
    const kimi = parseKimi(200, {
      usage: {
        limit: "100",
        used: "85",
        remaining: "15",
        resetTime: "2026-11-27T03:25:40Z",
      },
      limits: [
        {
          window: { duration: 5, timeUnit: "TIME_UNIT_HOUR" },
          detail: {
            limit: "100",
            used: "88",
            remaining: "12",
            resetTime: "2026-11-20T03:25:40Z",
          },
        },
      ],
      usages: {
        limit_5h: { used_ratio: 0, reset_time: RESET_5H },
        limit_7d: { used_ratio: 0, reset_time: RESET_WEEK },
      },
    });

    expect(kimi.rolling?.percent).toBe(88);
    expect(kimi.weekly?.percent).toBe(85);
  });

  test("uses a weekly duration counter when its summary is absent", () => {
    const kimi = parseKimi(200, {
      usages: { limit_5h: { used_ratio: 0.1, reset_time: RESET_5H } },
      limits: [
        {
          window: { duration: 7, timeUnit: "TIME_UNIT_DAY" },
          detail: {
            limit: 100,
            used: 40,
            remaining: 60,
            resetTime: RESET_WEEK,
          },
        },
      ],
    });

    expect(kimi.weekly?.percent).toBe(40);
    expect(kimi.weekly?.resetsAt).toBe(RESET_WEEK);
  });

  test("uses a weekly duration counter despite a stale summary reset", () => {
    const kimi = parseKimi(200, {
      usages: { limit_7d: { used_ratio: 0, reset_time: RESET_WEEK } },
      limits: [
        {
          window: { duration: 10080, timeUnit: "TIME_UNIT_MINUTE" },
          detail: {
            limit: 100,
            used: 40,
            remaining: 60,
            resetTime: "2026-11-28T03:25:39Z",
          },
        },
      ],
    });

    expect(kimi.weekly?.percent).toBe(40);
  });

  test("treats an empty usages map as absent for the top-level weekly counter", () => {
    const kimi = parseKimi(200, {
      usage: { limit: 100, used: 85, remaining: 15, resetTime: RESET_WEEK },
      usages: {},
    });

    expect(kimi.weekly?.percent).toBe(85);
  });

  test("keeps nonzero ratios and mismatched weekly summaries authoritative", () => {
    const kimi = parseKimi(200, {
      usage: {
        limit: 100,
        used: 90,
        remaining: 10,
        resetTime: "2026-11-28T00:00:00Z",
      },
      limits: [
        {
          window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" },
          detail: { limit: 100, used: 80, remaining: 20, resetTime: RESET_5H },
        },
      ],
      usages: {
        limit_5h: { used_ratio: 0.12, reset_time: RESET_5H },
        limit_7d: { used_ratio: 0, reset_time: RESET_WEEK },
      },
    });

    expect(kimi.rolling?.percent).toBe(12);
    expect(kimi.weekly?.percent).toBe(0);
  });

  test("falls back to the total monthly window as a whole", () => {
    const kimi = parseKimi(200, {
      usages: {
        limit_month_total: { used_ratio: 0.25, reset_time: RESET_MONTH },
      },
    });

    expect(kimi.rolling).toBeUndefined();
    expect(kimi.weekly).toBeUndefined();
    expect(kimi.monthly).toEqual({
      status: "ok",
      percent: 25,
      resetsAt: RESET_MONTH,
    });
    expect(kimi.percent).toBe(25);
    expect(kimi.label).toBe("month");
  });

  test("clamps ratios and rejects invalid counter limits", () => {
    const kimi = parseKimi(200, {
      limits: [
        {
          window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" },
          detail: { limit: 0, used: 50, remaining: 0, resetTime: RESET_5H },
        },
      ],
      usages: {
        limit_5h: { used_ratio: 2 },
        limit_7d: { used_ratio: -1 },
      },
    });

    expect(kimi.rolling?.percent).toBe(100);
    expect(kimi.weekly?.percent).toBe(0);
  });

  test("recognizes empty quota without inventing usage", () => {
    expect(parseKimi(200, { usages: {} })).toEqual({ status: "ok" });
    expect(
      parseKimi(200, { code: 0, data: { kind: "ok", quota: {} } }),
    ).toEqual({ status: "ok" });
  });

  test("rejects malformed and unsuccessful payloads", () => {
    expect(parseKimi(200, {})).toEqual({
      status: "error",
      error: "unrecognized payload",
    });
    expect(parseKimi(200, null)).toEqual({
      status: "error",
      error: "unrecognized payload",
    });
    expect(parseKimi(200, { code: 1001, data: {} })).toEqual({
      status: "error",
      error: "Kimi API code 1001",
    });
    expect(
      parseKimi(200, { code: 0, data: { kind: "error", quota: {} } }),
    ).toEqual({ status: "error", error: "Kimi quota error" });
  });

  test("maps HTTP failures consistently", () => {
    expect(parseKimi(401, {})).toEqual({
      status: "error",
      error: "unauthorized",
    });
    expect(parseKimi(403, {})).toEqual({
      status: "error",
      error: "unauthorized",
    });
    expect(parseKimi(429, {})).toEqual({
      status: "rate-limited",
      error: "rate limited",
    });
    expect(parseKimi(500, {})).toEqual({ status: "error", error: "HTTP 500" });
  });
});

describe("Kimi connection region", () => {
  test("rejects only the shared env connection before credential resolution", () => {
    expect(kimiConnectionError({ type: "env", name: "KIMI_API_KEY" })).toBe(
      KIMI_ENV_ERROR,
    );
    expect(
      kimiConnectionError({ type: "credential", id: "saved", label: "Kimi" }),
    ).toBeUndefined();
    expect(kimiConnectionError(undefined)).toBeUndefined();
  });
});

type KimiConnection = Parameters<typeof loadKimiProvider>[0];

async function withoutLogOutput<T>(run: () => Promise<T>): Promise<T> {
  const consoleError = console.error;
  const previousXdg = process.env.XDG_DATA_HOME;
  console.error = () => {};
  process.env.XDG_DATA_HOME = "/tmp/opencode/oc2usage-kimi-tests";
  try {
    return await run();
  } finally {
    console.error = consoleError;
    if (previousXdg === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = previousXdg;
  }
}

describe("loadKimiProvider", () => {
  test("rejects shared env auth before resolving the credential", async () => {
    const connection = {
      active: async () => ({ type: "env", name: "KIMI_API_KEY" }),
      resolve: async () => {
        throw new Error("credential must not be resolved");
      },
    } as unknown as KimiConnection;

    const result = await withoutLogOutput(() =>
      loadKimiProvider(
        connection,
        "kimi-code-plan-global",
        KIMI_GLOBAL_USAGE_URL,
        "rpc",
      ),
    );
    expect(result).toEqual({ status: "error", error: KIMI_ENV_ERROR });
  });

  test("fetches usage with a saved subscription API key", async () => {
    const connection = {
      active: async () => ({
        type: "credential",
        id: "kimi-cn",
        label: "Kimi",
      }),
      resolve: async () => ({ type: "key", key: "kimi-test-key" }),
    } as unknown as KimiConnection;
    const originalFetch = globalThis.fetch;
    let requestedUrl = "";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return Response.json({
        usages: { limit_5h: { used_ratio: 0.07, reset_time: RESET_5H } },
      });
    }) as typeof fetch;

    try {
      const result = await withoutLogOutput(() =>
        loadKimiProvider(
          connection,
          "kimi-code-plan-cn",
          KIMI_CN_USAGE_URL,
          "rpc",
        ),
      );
      expect(result.rolling?.percent).toBeCloseTo(7);
      expect(requestedUrl).toBe(KIMI_CN_USAGE_URL);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Kimi footer and snapshots", () => {
  const global = parseKimi(200, {
    usages: {
      limit_5h: { used_ratio: 0.12, reset_time: RESET_5H },
      limit_7d: { used_ratio: 0.38, reset_time: RESET_WEEK },
      limit_month_code: { used_ratio: 0.5, reset_time: RESET_MONTH },
    },
  });
  const cn = parseKimi(200, {
    usages: { limit_5h: { used_ratio: 0.05, reset_time: RESET_5H } },
  });
  const snap = { ...emptySnapshot(), kimi: global, kimiCn: cn };

  test("maps only the two coding-plan provider IDs", () => {
    expect(usageKindFromProviderID("kimi-code-plan-global")).toBe("kimi");
    expect(usageKindFromProviderID("KIMI-CODE-PLAN-GLOBAL")).toBe("kimi");
    expect(usageKindFromProviderID("kimi-code-plan-cn")).toBe("kimiCn");
    expect(usageKindFromProviderID("moonshotai")).toBeUndefined();
    expect(usageKindFromProviderID("moonshotai-cn")).toBeUndefined();
    expect(usageKindFromProviderID("kimi-for-coding")).toBeUndefined();
    expect(usageKindFromProviderID("my-kimi-proxy")).toBeUndefined();
  });

  test("formats each region with ordered windows", () => {
    expect(
      providerWindows(global, KIMI_WINDOW_LABELS).map((row) => row.label),
    ).toEqual(["5h", "week", "month"]);
    expect(formatFooter(snap, "kimi-code-plan-global")).toBe("kimi 12/38/50%");
    expect(formatFooter(snap, "kimi-code-plan-cn")).toBe("kimi-cn 5%");
    expect(formatCompact(snap)).toBe("kimi 12/38/50% · kimi-cn 5%");
  });

  test("shows separate regional detail cards", () => {
    const detail = formatDetail(snap);
    expect(detail).toContain("Kimi (kimi.ai) 5h");
    expect(detail).toContain("Kimi (kimi.com) 5h");
    expect(detail).toContain("50% used");
  });

  test("defaults both regions for old snapshots", () => {
    const old = {
      fetchedAt: "",
      grok: { status: "pending" },
      go: { status: "pending" },
      anthropic: { status: "pending" },
      meta: { status: "pending" },
      openai: { status: "pending" },
    };
    expect(asSnapshot(old).kimi).toEqual({ status: "pending" });
    expect(asSnapshot(old).kimiCn).toEqual({ status: "pending" });
  });

  test("hides unconnected providers without hiding pending or failed ones", () => {
    const withMissing = { ...snap, kimiCn: { status: "missing" } };
    expect(isProviderVisible(withMissing.kimi)).toBe(true);
    expect(isProviderVisible(withMissing.kimiCn)).toBe(false);
    expect(isProviderVisible({ status: "pending" })).toBe(true);
    expect(isProviderVisible({ status: "error", error: "timeout" })).toBe(true);

    const detail = formatDetail(withMissing);
    expect(detail).toContain("Kimi (kimi.ai)");
    expect(detail).not.toContain("Kimi (kimi.com)");
    expect(detail).not.toContain("not connected");
  });

  test("failed refreshes preserve only the matching region", () => {
    const merged = mergeProvider(global, { status: "error", error: "timeout" });
    expect(merged.rolling?.percent).toBe(12);
    expect(merged.weekly?.percent).toBe(38);
    expect(cn.rolling?.percent).toBe(5);
    expect(
      mergeProvider(cn, { status: "missing" }).rolling?.percent,
    ).toBeUndefined();
  });
});
