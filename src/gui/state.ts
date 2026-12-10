import { createKeyed, type Context } from "@opencode/plugin/gui";
import { createSignal, onCleanup, type Accessor } from "solid-js";
import {
  asSnapshot,
  canFetch,
  emptySnapshot,
  mergeSnapshot,
  type Snapshot,
} from "../format.ts";
import { Usage } from "../rpc.ts";

const TICK_MS = 30_000;

export type UsageState = {
  snapshot: Accessor<Snapshot>;
  /** The clock reset times and staleness are read against; ticks every 30s. */
  now: Accessor<number>;
  /** A forced refresh is in flight. */
  busy: Accessor<boolean>;
  /** Not busy, and the last fetch is at least 3 minutes old, as in the TUI dialog. */
  canRefresh(): boolean;
  refresh(force: boolean): Promise<void>;
};

/**
 * The window's usage snapshot. Fetches once, then follows the server part's `updated` events (sent after each turn),
 * and subscribes again whenever the desktop app's own server reconnects or restarts. Call from the window setup: the
 * subscription and timer end with its owner.
 */
export function createUsageState(ctx: Context): UsageState {
  const [snapshot, setSnapshot] = createSignal<Snapshot>(emptySnapshot());
  const [now, setNow] = createSignal(Date.now());
  const [busy, setBusy] = createSignal(false);

  const write = (next: Snapshot) => {
    setSnapshot((prev) => mergeSnapshot(prev, next));
  };

  const refresh = async (force: boolean) => {
    if (force) {
      if (busy()) return;
      setBusy(true);
    }
    try {
      write(asSnapshot(await ctx.client.rpc(Usage).get({ refresh: force })));
    } catch {
      // Server unreachable or its RPC not registered yet: keep the last snapshot.
    } finally {
      if (force) setBusy(false);
      setNow(Date.now());
    }
  };

  createKeyed(
    () => ({
      client: ctx.client,
      connected: ctx.servers.get("sidecar")?.connected !== false,
    }),
    (key) => {
      if (!key.connected) return;
      try {
        onCleanup(
          key.client
            .rpc(Usage)
            .events.on("updated", (event) => write(asSnapshot(event.data))),
        );
      } catch {
        // RPC may not be ready yet; the next reconnect subscribes again.
      }
      void refresh(false);
    },
    {
      equals: (previous, next) =>
        previous.client === next.client &&
        previous.connected === next.connected,
    },
  );

  const timer = setInterval(() => setNow(Date.now()), TICK_MS);
  onCleanup(() => clearInterval(timer));

  return {
    snapshot,
    now,
    busy,
    canRefresh: () => {
      if (busy()) return false;
      const at = Date.parse(snapshot().fetchedAt);
      return !Number.isFinite(at) || canFetch(at, now());
    },
    refresh,
  };
}
