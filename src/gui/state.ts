import {
  asSnapshot,
  canFetch,
  emptySnapshot,
  mergeSnapshot,
  type Snapshot,
} from "../format.ts";
import { LOCAL, usageServerKey } from "./source.ts";

/**
 * The server part's RPC id (`Usage` in `src/rpc.ts`). The GUI calls it by id through `Server.RpcAsync`: it cannot load
 * the contract's runtime (`@opencode/plugin/rpc`).
 */
export const USAGE_RPC_ID = "ocUsage";

/** The type the server part's `updated` event has on a server's event stream. */
export const USAGE_EVENT = `rpc.${USAGE_RPC_ID}.updated`;

/** What `Server.RpcAsync` answers, as far as it is read here. */
export type RpcAnswer = {
  ok: boolean;
  status?: number;
  json?: unknown;
  error?: string;
};

/** Calls the `ocUsage` RPC's `get` on server `key` (a `ServerInfo.key`, `local` for the app's own server). */
export type UsageCall = (
  key: string,
  input: { refresh: boolean },
) => Promise<RpcAnswer>;

export type ServerUsage = {
  snapshot: Snapshot;
  /**
   * Undefined until the server first answers; true once its `ocUsage` RPC answered; false when, never having
   * answered, it has no `ocUsage` RPC or this copy of the GUI part may not reach it.
   */
  available?: boolean;
  /** Why the last fetch failed, until one succeeds. */
  error?: string;
  /** A forced refresh is in flight. */
  busy: boolean;
};

/**
 * What an answer says about a server: it answered; it has no usage to give (no `ocUsage` RPC, which answers 400
 * `rpc.unavailable`, another 4xx, or a server this copy may not reach); or it failed for now (no answer, a timeout,
 * 429, 5xx), to ask again later.
 */
export type AnswerKind = "ok" | "absent" | "transient";

/** How long a server that failed for now waits before the next fetch. */
export const RETRY_MS = 60_000;

export type UsageStore = {
  /** Server `key`'s usage, empty and pending until it first answers. */
  get(key: string): ServerUsage;
  /** Which server's usage a session on server `key` shows; see `usageServerKey`. */
  source(key: string): string;
  /**
   * Fetches server `key`'s usage once; its `updated` events keep it current after that. A server that failed for now
   * is fetched again from the first call `RETRY_MS` later.
   */
  ensure(key: string): void;
  /** Fetches server `key`'s usage now. A forced refresh asks the server part to skip its 3-minute cache. */
  refresh(key: string, force: boolean): Promise<void>;
  /** Applies an `updated` event's data from server `key`. */
  apply(key: string, data: unknown): void;
  /** Not busy, and the last fetch is at least 3 minutes old, as in the TUI dialog. */
  canRefresh(key: string, now: number): boolean;
  /** Fetches again at the next `ensure`, e.g. after the server reconnects. */
  invalidate(key?: string): void;
};

/** A snapshot from the server part, or undefined for anything else. */
export function snapshotFrom(value: unknown): Snapshot | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (!record.grok || typeof record.grok !== "object") return undefined;
  if (!record.go || typeof record.go !== "object") return undefined;
  return asSnapshot(value);
}

export function answerKind(answer: RpcAnswer): AnswerKind {
  if (answer.ok) return snapshotFrom(rpcOutput(answer.json)) ? "ok" : "absent";
  const status = answer.status ?? 0;
  if (status === 0)
    return /cannot target/i.test(answer.error ?? "") ? "absent" : "transient";
  if (status === 408 || status === 429 || status >= 500) return "transient";
  return "absent";
}

/** The method output in an RPC answer: `{ output }` from `/api/rpc/<id>/<method>`, which may be wrapped in `data`. */
export function rpcOutput(json: unknown): unknown {
  if (!json || typeof json !== "object") return undefined;
  const record = json as Record<string, unknown>;
  if ("output" in record) return record.output;
  const data = record.data;
  if (data && typeof data === "object" && "output" in data)
    return (data as Record<string, unknown>).output;
  return json;
}

/** The snapshot in an `updated` event's data: the data itself, or the published event (`{ type, data }`) around it. */
export function eventSnapshot(data: unknown): Snapshot | undefined {
  const direct = snapshotFrom(data);
  if (direct) return direct;
  if (!data || typeof data !== "object") return undefined;
  return snapshotFrom((data as Record<string, unknown>).data);
}

/**
 * Usage per server for the Desktop and Web GUI part, kept in plain objects: the host redraws when `changed` fires.
 * `spawn` runs a fetch outside the caller, e.g. outside a render (`task.spawn` in the app, a direct call in tests).
 */
export function createUsageStore(options: {
  call: UsageCall;
  changed: () => void;
  spawn?: (run: () => void) => void;
  now?: () => number;
}): UsageStore {
  const { call, changed } = options;
  const spawn = options.spawn ?? ((run: () => void) => run());
  const now = options.now ?? Date.now;
  const servers = new Map<string, ServerUsage>();
  const started = new Set<string>();
  /** When a server that failed for now may be fetched again. */
  const retryAt = new Map<string, number>();

  const get = (key: string) => {
    let state = servers.get(key);
    if (!state) {
      state = { snapshot: emptySnapshot(), busy: false };
      servers.set(key, state);
    }
    return state;
  };

  /** Takes a snapshot unless it is older than the one held: a slow fetch may land after a newer event. */
  const write = (state: ServerUsage, next: Snapshot) => {
    state.available = true;
    state.error = undefined;
    const at = Date.parse(next.fetchedAt);
    const held = Date.parse(state.snapshot.fetchedAt);
    if (Number.isFinite(at) && Number.isFinite(held) && at < held) return;
    state.snapshot = mergeSnapshot(state.snapshot, next);
  };

  const failed = (
    key: string,
    state: ServerUsage,
    kind: AnswerKind,
    error: string,
  ) => {
    state.error = error;
    if (kind === "absent") {
      // A server that answered before keeps its last snapshot.
      if (state.available !== true) state.available = false;
      return;
    }
    started.delete(key);
    retryAt.set(key, now() + RETRY_MS);
  };

  const refresh = async (key: string, force: boolean) => {
    const state = get(key);
    if (force) {
      if (state.busy) return;
      state.busy = true;
      changed();
    }
    started.add(key);
    retryAt.delete(key);
    try {
      const answer = await call(key, { refresh: force });
      const kind = answerKind(answer);
      const next = snapshotFrom(rpcOutput(answer.json));
      if (kind === "ok" && next) write(state, next);
      else
        failed(
          key,
          state,
          kind,
          answer.error ||
            (answer.status ? `HTTP ${answer.status}` : "no answer"),
        );
    } catch (error) {
      failed(
        key,
        state,
        "transient",
        error instanceof Error ? error.message : "request failed",
      );
    } finally {
      if (force) state.busy = false;
      changed();
    }
  };

  return {
    get,
    source: (key) => usageServerKey(key, get(key).available),
    ensure: (key) => {
      if (started.has(key)) return;
      const at = retryAt.get(key);
      if (at !== undefined && now() < at) return;
      started.add(key);
      spawn(() => void refresh(key, false));
    },
    refresh,
    apply: (key, data) => {
      const next = eventSnapshot(data);
      if (!next) return;
      write(get(key || LOCAL), next);
      changed();
    },
    canRefresh: (key, now) => {
      const state = get(key);
      if (state.busy) return false;
      const at = Date.parse(state.snapshot.fetchedAt);
      return !Number.isFinite(at) || canFetch(at, now);
    },
    invalidate: (key) => {
      if (key === undefined) {
        started.clear();
        retryAt.clear();
      } else {
        started.delete(key);
        retryAt.delete(key);
      }
    },
  };
}
