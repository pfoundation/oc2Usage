import { describe, expect, test } from "bun:test";
import { loadGoProvider } from "../src/index.ts";
import {
  emptySnapshot,
  formatFooter,
  usageKindFromProviderID,
} from "../src/format.ts";
import { GO_USAGE_URL } from "../src/providers.ts";

type GoConnection = Parameters<typeof loadGoProvider>[0];
type Active = { type: "credential"; id: string; label: string };

function connectionWith(active: {
  legacy?: boolean;
  unified?: boolean;
}): GoConnection {
  return {
    active: async (id: string) => {
      if (id === "opencode-go" && active.legacy) {
        return { type: "credential", id: "legacy", label: "Go" };
      }
      if (id === "opencode" && active.unified) {
        return { type: "credential", id: "unified", label: "OpenCode" };
      }
      return undefined;
    },
    resolve: async (connection: Active) => ({
      type: "key",
      key: `${connection.id}-test-key`,
    }),
  } as unknown as GoConnection;
}

async function withoutLogOutput<T>(run: () => Promise<T>): Promise<T> {
  const consoleError = console.error;
  const previousXdg = process.env.XDG_DATA_HOME;
  console.error = () => {};
  process.env.XDG_DATA_HOME = "/tmp/opencode/oc2usage-go-tests";
  try {
    return await run();
  } finally {
    console.error = consoleError;
    if (previousXdg === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = previousXdg;
  }
}

describe("loadGoProvider", () => {
  test("uses the unified OpenCode connection when legacy Go is absent", async () => {
    const originalFetch = globalThis.fetch;
    const authorizations: string[] = [];
    const urls: string[] = [];
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      urls.push(String(input));
      authorizations.push(
        new Headers(init?.headers).get("Authorization") ?? "",
      );
      return Response.json({
        usage: {
          rolling: {
            status: "ok",
            percent: 30,
            resetsAt: "2026-11-29T23:00:00Z",
          },
        },
      });
    }) as typeof fetch;

    try {
      const result = await withoutLogOutput(() =>
        loadGoProvider(connectionWith({ unified: true }), "rpc"),
      );
      expect(result.rolling?.percent).toBe(30);
      expect(urls).toEqual([GO_USAGE_URL]);
      expect(authorizations).toEqual(["Bearer unified-test-key"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("keeps legacy precedence and never retries unified after a 401", async () => {
    const originalFetch = globalThis.fetch;
    const authorizations: string[] = [];
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      authorizations.push(
        new Headers(init?.headers).get("Authorization") ?? "",
      );
      return Response.json(
        { error: { type: "authentication_error", code: "api_key_expired" } },
        { status: 401 },
      );
    }) as typeof fetch;

    try {
      const result = await withoutLogOutput(() =>
        loadGoProvider(connectionWith({ legacy: true, unified: true }), "rpc"),
      );
      expect(result.status).toBe("error");
      expect(result.error).toContain("create a new personal API key");
      expect(authorizations).toEqual(["Bearer legacy-test-key"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("reports missing without fetching when neither connection exists", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
    ): Promise<Response> => {
      throw new Error("fetch must not be called");
    }) as typeof fetch;

    try {
      const result = await withoutLogOutput(() =>
        loadGoProvider(connectionWith({}), "rpc"),
      );
      expect(result).toEqual({ status: "missing" });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("unified OpenCode footer", () => {
  test("selects Go usage for unified provider IDs", () => {
    expect(usageKindFromProviderID("opencode")).toBe("go");
    expect(usageKindFromProviderID("opencode/kimi-k3")).toBe("go");
    expect(usageKindFromProviderID("opencode-compatible")).toBeUndefined();

    const snapshot = {
      ...emptySnapshot(),
      go: { status: "ok", percent: 30, label: "5h" },
    };
    expect(formatFooter(snapshot, "opencode")).toBe("go 30%");
    expect(formatFooter(snapshot, "opencode/kimi-k3")).toBe("go 30%");
  });
});
