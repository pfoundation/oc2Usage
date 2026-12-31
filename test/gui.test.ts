import { describe, expect, test } from "bun:test";
import { build } from "esbuild";
import { manifestWithVersion, options } from "../scripts/build-gui.ts";
import {
  bundleRequires,
  fileProblems,
  unprovidedRequires,
} from "../scripts/check-gui-bundle.ts";
import {
  emptySnapshot,
  mergeSnapshot,
  PAYG_MESSAGE,
  type Snapshot,
} from "../src/format.ts";
import { onServerEvents } from "../src/gui/events.ts";
import { pillTone, pillView } from "../src/gui/pill.ts";
import { LOCAL, usageServerKey } from "../src/gui/source.ts";
import {
  answerKind,
  createUsageStore,
  RETRY_MS,
  eventSnapshot,
  rpcOutput,
  snapshotFrom,
  USAGE_EVENT,
  USAGE_RPC_ID,
  type RpcAnswer,
} from "../src/gui/state.ts";
import { Usage } from "../src/rpc.ts";
import { isTurnEnd } from "../src/turn.ts";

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
    'const plugin=require("@opencode/plugin"),ui=require("@opencode/ui");',
    "const c=require('@opentui/core');",
    'require("node:fs");require("@opencode/plugin/gui");require("@opencode/ui");',
  ].join("\n");

  test("lists each required module once", () => {
    expect(bundleRequires(code)).toEqual([
      "@opencode/plugin",
      "@opencode/plugin/gui",
      "@opencode/ui",
      "@opentui/core",
      "node:fs",
    ]);
  });

  test("flags modules the host does not provide", () => {
    expect(unprovidedRequires(code)).toEqual([
      "@opencode/plugin/gui",
      "@opentui/core",
      "node:fs",
    ]);
  });

  test("accepts the files the host reads", () => {
    expect(fileProblems("plugin.toml", 400)).toEqual([]);
    expect(fileProblems("init.js", 30_000)).toEqual([]);
    expect(fileProblems("locales/en.json", 400)).toEqual([]);
    expect(fileProblems("icons/gauge.svg", 300)).toEqual([]);
  });

  test("flags files the host skips or refuses", () => {
    expect(fileProblems("init.cjs", 10)).toHaveLength(1);
    expect(fileProblems("logo.svg", 10)).toHaveLength(1);
    expect(fileProblems("init.js", 3 * 1024 * 1024)).toHaveLength(1);
    expect(fileProblems("a/b/c/d/e.js", 10)).toHaveLength(1);
  });
});

describe("manifestWithVersion", () => {
  test("sets the version line", () => {
    const toml = 'id = "oc-usage"\nversion = "0.0.0"\ncontract = "1.22"\n';
    expect(manifestWithVersion(toml, "26.12.0")).toBe(
      'id = "oc-usage"\nversion = "26.12.0"\ncontract = "1.22"\n',
    );
  });

  test("fails without a version line", () => {
    expect(() => manifestWithVersion('id = "x"\n', "1.0.0")).toThrow();
  });
});

describe("usageServerKey", () => {
  const remote = "http://10.0.0.5:4096";

  test("the app's own server answers for its sessions and Home", () => {
    expect(usageServerKey(undefined, undefined)).toBe(LOCAL);
    expect(usageServerKey(LOCAL, undefined)).toBe(LOCAL);
    expect(usageServerKey(LOCAL, false)).toBe(LOCAL);
  });

  test("a remote session reads its own server's usage", () => {
    expect(usageServerKey(remote, true)).toBe(remote);
  });

  test("a remote server stays selected while it loads", () => {
    expect(usageServerKey(remote, undefined)).toBe(remote);
  });

  test("falls back to the app's own server when the remote never answered", () => {
    expect(usageServerKey(remote, false)).toBe(LOCAL);
  });
});

describe("usage store", () => {
  const remote = "http://10.0.0.5:4096";
  const good = snapshot({
    anthropic: { status: "ok", rolling: { percent: 8, resetsAt: at(HOUR) } },
  });

  function setup(answers: Record<string, RpcAnswer | Error>) {
    const calls: { key: string; refresh: boolean }[] = [];
    let changes = 0;
    const store = createUsageStore({
      call: async (key, input) => {
        calls.push({ key, refresh: input.refresh });
        const answer = answers[key];
        if (answer instanceof Error) throw answer;
        return answer ?? { ok: false, status: 0 };
      },
      changed: () => changes++,
    });
    return { store, calls, changes: () => changes };
  }

  test("reads the RPC output and marks the server available", async () => {
    const { store, calls } = setup({
      [LOCAL]: { ok: true, status: 200, json: { output: good } },
    });
    await store.refresh(LOCAL, false);
    expect(calls).toEqual([{ key: LOCAL, refresh: false }]);
    expect(store.get(LOCAL).available).toBe(true);
    expect(store.get(LOCAL).snapshot.anthropic).toEqual(good.anthropic);
  });

  test("fetches each server once from ensure", async () => {
    const { store, calls } = setup({
      [LOCAL]: { ok: true, status: 200, json: { output: good } },
    });
    store.ensure(LOCAL);
    store.ensure(LOCAL);
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    store.invalidate();
    store.ensure(LOCAL);
    expect(calls).toHaveLength(2);
  });

  test("falls back to the app's server when the session's server never answers", async () => {
    const { store } = setup({
      [remote]: { ok: false, status: 403, error: "blocked" },
      [LOCAL]: { ok: true, status: 200, json: { output: good } },
    });
    expect(store.source(remote)).toBe(remote);
    await store.refresh(remote, false);
    expect(store.get(remote).available).toBe(false);
    expect(store.source(remote)).toBe(LOCAL);
  });

  test("a server that answered keeps its snapshot through a failure", async () => {
    const answers: Record<string, RpcAnswer | Error> = {
      [remote]: { ok: true, status: 200, json: { output: good } },
    };
    const { store } = setup(answers);
    await store.refresh(remote, false);
    answers[remote] = new Error("offline");
    await store.refresh(remote, true);
    expect(store.get(remote).available).toBe(true);
    expect(store.source(remote)).toBe(remote);
    expect(store.get(remote).snapshot.anthropic).toEqual(good.anthropic);
    expect(store.get(remote).busy).toBe(false);
  });

  test("an answer that is no snapshot counts as no answer", async () => {
    const { store } = setup({
      [remote]: { ok: true, status: 200, json: { output: { nope: true } } },
    });
    await store.refresh(remote, false);
    expect(store.get(remote).available).toBe(false);
  });

  test("applies pushed events per server", () => {
    const { store, changes } = setup({});
    store.apply(remote, good);
    expect(store.get(remote).available).toBe(true);
    expect(store.get(LOCAL).available).toBeUndefined();
    store.apply(remote, { type: USAGE_EVENT, data: good });
    store.apply(remote, { nope: true });
    expect(changes()).toBe(2);
  });

  test("a forced refresh is not repeated while busy, nor within 3 minutes", async () => {
    let release = () => {};
    const store = createUsageStore({
      call: () =>
        new Promise<RpcAnswer>((resolve) => {
          release = () =>
            resolve({ ok: true, status: 200, json: { output: good } });
        }),
      changed: () => {},
    });
    const first = store.refresh(LOCAL, true);
    expect(store.get(LOCAL).busy).toBe(true);
    expect(store.canRefresh(LOCAL, NOW)).toBe(false);
    await store.refresh(LOCAL, true);
    release();
    await first;
    expect(store.canRefresh(LOCAL, NOW)).toBe(false);
    expect(store.canRefresh(LOCAL, NOW + 3 * 60_000)).toBe(true);
  });
});

describe("answerKind", () => {
  const good = snapshot({});

  test("an answer with a snapshot is ok; other 2xx bodies are no usage", () => {
    expect(answerKind({ ok: true, status: 200, json: { output: good } })).toBe(
      "ok",
    );
    expect(answerKind({ ok: true, status: 200, json: { output: {} } })).toBe(
      "absent",
    );
  });

  test("no ocUsage RPC, or a server out of this copy's reach, is absent", () => {
    expect(
      answerKind({
        ok: false,
        status: 400,
        error: "RPC is unavailable: ocUsage",
      }),
    ).toBe("absent");
    expect(answerKind({ ok: false, status: 404 })).toBe("absent");
    expect(
      answerKind({
        ok: false,
        status: 0,
        error: 'Remote plugin cannot target server "local"',
      }),
    ).toBe("absent");
  });

  test("timeouts, dropped links, 429 and 5xx are transient", () => {
    expect(answerKind({ ok: false, status: 0, error: "timed out" })).toBe(
      "transient",
    );
    expect(
      answerKind({
        ok: false,
        status: 0,
        error: 'Server "x" is not connected',
      }),
    ).toBe("transient");
    expect(answerKind({ ok: false, status: 429 })).toBe("transient");
    expect(answerKind({ ok: false, status: 503 })).toBe("transient");
  });
});

describe("usage store failures", () => {
  const remote = "http://10.0.0.5:4096";
  const at0 = snapshot({
    fetchedAt: at(0),
    go: { status: "ok", rolling: { percent: 10 } },
  });
  const older = snapshot({
    fetchedAt: at(-HOUR),
    go: { status: "ok", rolling: { percent: 5 } },
  });

  test("a transient failure keeps the server pending and retries after RETRY_MS", async () => {
    let clock = NOW;
    let answer: RpcAnswer = { ok: false, status: 0, error: "timed out" };
    let calls = 0;
    const store = createUsageStore({
      call: async () => {
        calls++;
        return answer;
      },
      changed: () => {},
      now: () => clock,
    });
    store.ensure(remote);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(1);
    expect(store.get(remote).available).toBeUndefined();
    expect(store.get(remote).error).toBe("timed out");
    expect(store.source(remote)).toBe(remote);
    store.ensure(remote);
    expect(calls).toBe(1);
    clock += RETRY_MS;
    answer = { ok: true, status: 200, json: { output: at0 } };
    store.ensure(remote);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(2);
    expect(store.get(remote).available).toBe(true);
    expect(store.get(remote).error).toBeUndefined();
  });

  test("an absent server records why and is not retried", async () => {
    let calls = 0;
    const store = createUsageStore({
      call: async () => {
        calls++;
        return { ok: false, status: 400, error: "RPC is unavailable: ocUsage" };
      },
      changed: () => {},
    });
    store.ensure(remote);
    await Promise.resolve();
    await Promise.resolve();
    store.ensure(remote);
    expect(calls).toBe(1);
    expect(store.get(remote).available).toBe(false);
    expect(store.get(remote).error).toBe("RPC is unavailable: ocUsage");
  });

  test("an answer older than the held snapshot does not replace it", async () => {
    const store = createUsageStore({
      call: async () => ({ ok: true, status: 200, json: { output: older } }),
      changed: () => {},
    });
    store.apply(remote, at0);
    await store.refresh(remote, false);
    expect(store.get(remote).snapshot.fetchedAt).toBe(at0.fetchedAt);
    expect(store.get(remote).snapshot.go).toEqual(at0.go);
  });
});

describe("RPC and event payloads", () => {
  const good = snapshot({});

  test("rpcOutput unwraps output, also inside data", () => {
    expect(rpcOutput({ output: good })).toBe(good);
    expect(rpcOutput({ data: { output: good } })).toBe(good);
    expect(rpcOutput(good)).toBe(good);
    expect(rpcOutput(undefined)).toBeUndefined();
  });

  test("snapshotFrom accepts only snapshots", () => {
    expect(snapshotFrom(good)?.fetchedAt).toBe(good.fetchedAt);
    expect(snapshotFrom({})).toBeUndefined();
    expect(snapshotFrom("x")).toBeUndefined();
  });

  test("eventSnapshot reads the data or the published event around it", () => {
    expect(eventSnapshot(good)?.fetchedAt).toBe(good.fetchedAt);
    expect(eventSnapshot({ type: USAGE_EVENT, data: good })?.fetchedAt).toBe(
      good.fetchedAt,
    );
    expect(eventSnapshot(null)).toBeUndefined();
  });
});

describe("isTurnEnd", () => {
  test("success, failure and interruptions end a turn", () => {
    expect(isTurnEnd("session.execution.succeeded")).toBe(true);
    expect(isTurnEnd("session.execution.failed", {})).toBe(true);
    expect(isTurnEnd("session.execution.interrupted", { reason: "user" })).toBe(
      true,
    );
  });

  test("a shutdown and other events do not", () => {
    expect(
      isTurnEnd("session.execution.interrupted", { reason: "shutdown" }),
    ).toBe(false);
    expect(isTurnEnd("session.execution.started")).toBe(false);
    expect(isTurnEnd(USAGE_EVENT)).toBe(false);
  });
});

describe("RPC id", () => {
  test("the GUI calls the id the server part registers", () => {
    expect(Usage.id).toBe(USAGE_RPC_ID);
    expect(USAGE_EVENT).toBe(`rpc.${Usage.id}.updated`);
  });
});

/** `Server.OnEvent` as OpenCode 2.7.0 has it: a remote server's copy that asks for another server's events throws. */
function eventHost(remote: boolean) {
  const calls: { prefix: string; allServers: boolean }[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  return {
    calls,
    listeners,
    OnEvent(prefix: string, options?: { allServers?: boolean }) {
      const allServers = options?.allServers === true;
      calls.push({ prefix, allServers });
      if (remote && allServers)
        throw new Error(
          "Remote plugin cannot subscribe to events from another server",
        );
      return {
        Connect: (run: (event: unknown) => void) =>
          void listeners.set(prefix, run),
      };
    },
  };
}

describe("onServerEvents", () => {
  test("a local copy hears every server", () => {
    const host = eventHost(false);
    onServerEvents(host, USAGE_EVENT);
    expect(host.calls).toEqual([{ prefix: USAGE_EVENT, allServers: true }]);
  });

  test("a remote server's copy falls back to its own server", () => {
    const host = eventHost(true);
    onServerEvents(host, USAGE_EVENT).Connect(() => {});
    expect(host.calls).toEqual([
      { prefix: USAGE_EVENT, allServers: true },
      { prefix: USAGE_EVENT, allServers: false },
    ]);
    expect(host.listeners.has(USAGE_EVENT)).toBe(true);
  });

  test("another failure still surfaces", () => {
    const host = {
      OnEvent(): never {
        throw new Error("no events");
      },
    };
    expect(() => onServerEvents(host, USAGE_EVENT)).toThrow("no events");
  });
});

describe("GUI part setup", () => {
  /** Bundles init.ts as the build does and runs its window half against a stub host. */
  async function load(remote: boolean) {
    const built = await build({ ...options, write: false });
    const events = eventHost(remote);
    const signal = { Connect: () => {}, Fire: () => {}, Version: () => 0 };
    const services: Record<string, unknown> = {
      Server: { ...events, Connected: signal },
      Servers: { Current: () => null, List: () => [], Changed: signal },
      Sessions: {
        Get: () => null,
        Routed: () => null,
        RoutedChanged: signal,
        Changed: signal,
      },
      Composer: { Model: () => null, PickerChanged: signal },
      Dialog: {},
      I18n: { T: (key: string) => key, Changed: signal },
    };
    const added: string[] = [];
    const ctx = {
      GetService: (name: string) => services[name],
      CreateSignal: () => signal,
      Disposing: signal,
      AddCommand: (spec: { id: string }) => added.push(`command:${spec.id}`),
      AddComposerPill: (spec: { id: string }) => added.push(`pill:${spec.id}`),
      AddDialog: (spec: { id: string }) => added.push(`dialog:${spec.id}`),
    };
    const module = { exports: undefined as unknown };
    new Function(
      "require",
      "module",
      "task",
      "setInterval",
      "clearInterval",
      built.outputFiles[0]!.text,
    )(
      () => ({ defineWindow: (setup: unknown) => setup }),
      module,
      {},
      () => 0,
      () => {},
    );
    (module.exports as (context: unknown) => void)(ctx);
    return { added, listeners: [...events.listeners.keys()] };
  }

  for (const remote of [false, true])
    test(`completes for a ${remote ? "remote server's" : "local"} copy`, async () => {
      expect(await load(remote)).toEqual({
        added: ["command:show", "pill:usage", "dialog:limits"],
        listeners: [USAGE_EVENT, "session.execution."],
      });
    });
});
