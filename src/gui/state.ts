import { createKeyed, type Context } from "@opencode/plugin/gui";
import {
  createRoot,
  createSignal,
  getOwner,
  onCleanup,
  type Accessor,
  type Setter,
} from "solid-js";
import {
  asSnapshot,
  canFetch,
  emptySnapshot,
  mergeSnapshot,
  type Snapshot,
} from "../format.ts";
import { Usage } from "../rpc.ts";
import { usageServerID, SIDECAR } from "./source.ts";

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
  /** The server's name, for a server other than the desktop app's own. */
  serverName: Accessor<string | undefined>;
  /** Undefined until the server first answers; true once its `ocUsage` RPC answered, false while it never has. */
  available: Accessor<boolean | undefined>;
};

export type UsageHub = {
  now: Accessor<number>;
  /**
   * The usage of a session's server, from that server's `oc.usage` server part and its provider connections. Falls
   * back to the desktop app's own server while the session's server has never answered the RPC, e.g. when it does
   * not load the plugin.
   */
  forServer(serverID: string | undefined): UsageState;
};

/**
 * One server's usage snapshot. Fetches once, then follows the server part's `updated` events (sent after each turn),
 * and subscribes again whenever that server reconnects or restarts.
 */
function createServerUsage(
  ctx: Context,
  serverID: string,
  now: Accessor<number>,
  setNow: Setter<number>,
): UsageState {
  const [snapshot, setSnapshot] = createSignal<Snapshot>(emptySnapshot());
  const [busy, setBusy] = createSignal(false);
  const [available, setAvailable] = createSignal<boolean>();

  const server = () => ctx.servers.get(serverID);
  // The desktop app's own server is `ctx.client`; read every client where it is used: it changes on restart.
  const client = () => (serverID === SIDECAR ? ctx.client : server()?.client);

  const write = (next: Snapshot) => {
    setSnapshot((prev) => mergeSnapshot(prev, next));
  };

  const refresh = async (force: boolean) => {
    const current = client();
    if (!current) return;
    if (force) {
      if (busy()) return;
      setBusy(true);
    }
    try {
      write(asSnapshot(await current.rpc(Usage).get({ refresh: force })));
      setAvailable(true);
    } catch {
      // Unreachable, or no `ocUsage` RPC there. A server that answered before keeps its last snapshot.
      if (available() !== true) setAvailable(false);
    } finally {
      if (force) setBusy(false);
      setNow(Date.now());
    }
  };

  createKeyed(
    () => ({ client: client(), connected: server()?.connected !== false }),
    (key) => {
      if (!key.client || !key.connected) return;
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
    serverName: () =>
      serverID === SIDECAR ? undefined : (server()?.name ?? serverID),
    available,
  };
}

/**
 * Usage per server, created on first use for the servers whose sessions show a pill or open the dialog. Call from
 * the window setup: every subscription and the timer end with its owner.
 */
export function createUsageHub(ctx: Context): UsageHub {
  const owner = getOwner();
  const [now, setNow] = createSignal(Date.now());
  const servers = new Map<string, { state: UsageState; dispose(): void }>();

  const state = (serverID: string) => {
    let entry = servers.get(serverID);
    if (!entry) {
      // Its own root, so a server's subscription outlives the pill render that first asked for it; the plugin's
      // owner stays its context, and the cleanup below disposes it.
      entry = createRoot(
        (dispose) => ({
          state: createServerUsage(ctx, serverID, now, setNow),
          dispose,
        }),
        owner ?? undefined,
      );
      servers.set(serverID, entry);
    }
    return entry.state;
  };

  const timer = setInterval(() => setNow(Date.now()), TICK_MS);
  onCleanup(() => {
    clearInterval(timer);
    for (const entry of servers.values()) entry.dispose();
    servers.clear();
  });

  return {
    now,
    forServer: (serverID) => {
      // Read the session's server first, so a server that answers later moves the view back to it.
      const own =
        serverID && serverID !== SIDECAR ? state(serverID) : undefined;
      return state(usageServerID(serverID, own?.available()));
    },
  };
}
