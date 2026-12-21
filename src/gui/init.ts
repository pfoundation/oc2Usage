import { formatFetchedAt, formatReset, type WindowRow } from "../format.ts";
import { isTurnEnd } from "../turn.ts";
import { USAGE_CARDS } from "../usage-providers.ts";
import {
  buildUsageTable,
  type UsageColumn,
  type UsageTableRow,
} from "../usage-table.ts";
import { pillTone, pillView } from "./pill.ts";
import { LOCAL } from "./source.ts";
import {
  createUsageStore,
  USAGE_EVENT,
  USAGE_RPC_ID,
  type UsageCall,
} from "./state.ts";

// The host provides these modules; the build keeps them as `require` calls.
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

/** How often the pill and the dialog redraw, so reset times and staleness stay current. */
const TICK_MS = 60_000;

const DIALOG = "limits";

const COLUMN_KEYS: Record<UsageColumn, string> = {
  rolling: "column.rolling",
  weekly: "column.weekly",
  monthly: "column.monthly",
  other: "column.other",
};

/** The bar's fill: the accent below 70%, then warning, then danger from 90%, as the pill's tone. */
function progressTone(percent: number): "accent" | "warning" | "danger" {
  const tone = pillTone(percent);
  return tone === "danger" || tone === "warning" ? tone : "accent";
}

function percentColor(percent: number): Color {
  const tone = progressTone(percent);
  return tone === "accent" ? "text-strong" : `status-${tone}`;
}

/**
 * OpenCode Desktop and Web part (`./gui-experimental`): a composer pill with the session model's usage, as the TUI
 * footer chip shows it, and the `/limits` dialog. A session shows the usage of its own server, which runs it with its
 * own provider connections, through that server's `oc.usage` server part. When the session's server does not load the
 * plugin, the app's own server serves this part and its usage shows instead.
 */
module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Servers = ctx.GetService("Servers");
  const Sessions = ctx.GetService("Sessions");
  const Composer = ctx.GetService("Composer");
  const Dialog = ctx.GetService("Dialog");
  const I18n = ctx.GetService("I18n");

  // Fired on every change: it redraws the window, and its version keys the dialog's memo.
  const changed = ctx.CreateSignal();
  const t = (key: string) => I18n.T(key);

  /** The workspace folder last seen per server, sent as the RPC's location. */
  const directories = new Map<string, string>();
  const current = () => Servers.Current() ?? LOCAL;

  const call: UsageCall = (key, input) => {
    // Always name the server. Without one, Desktop sends to the window's active server but OpenCode Web and remote
    // copies of this part send to the server they came from, which would file that server's usage under another's
    // name. A copy that may not reach `key` gets an error answer instead, and the session falls back to `local`.
    const directory = directories.get(key);
    return Server.RpcAsync(
      USAGE_RPC_ID,
      "get",
      input,
      directory ? { server: key, directory } : { server: key },
    );
  };

  const store = createUsageStore({
    call,
    changed: () => changed.Fire(),
    // Fetches start from renders (the pill's `show`, the dialog); defer them past the render.
    spawn: (run) => void task.defer(run),
  });

  /** The server that owns a session, remembering its folder for RPC calls. */
  const sessionServer = (sessionId: string | undefined): string => {
    const session = sessionId ? Sessions.Get(sessionId) : null;
    const key = session?.serverId || current();
    if (session?.directory) directories.set(key, session.directory);
    return key;
  };

  /** The server whose usage a session on server `key` shows, fetching it once. */
  const usageOf = (key: string): string => {
    store.ensure(key);
    const source = store.source(key);
    if (source !== key) store.ensure(source);
    return source;
  };

  /**
   * The server to name beside usage from `source` for a session on server `key`: a remote server, or the app's own
   * when it stands in for the session's server. Nothing for the app's own usage in its own sessions.
   */
  const sourceName = (key: string, source: string): string | undefined => {
    if (source === LOCAL && key === LOCAL) return undefined;
    const name = Servers.List().find((server) => server.key === source)?.name;
    if (source === LOCAL) return name ?? t("server.local");
    return name ?? source;
  };

  const show = (sessionId = Sessions.Routed()?.id) => {
    const key = sessionServer(sessionId);
    // The dialog works out the answering server as it draws, so it follows a fallback that comes later.
    task.spawn(() => store.refresh(usageOf(key), true));
    Dialog.Open(DIALOG, { server: key });
  };

  // Server parts push a snapshot after each turn. A window hears only the server it works with now; the event says
  // which one that is.
  Server.OnEvent(USAGE_EVENT, { allServers: true }).Connect((event) => {
    store.apply(event.server ?? event.serverId, event.data);
  });

  // A session whose server lacks the plugin shows the app's own server's usage, whose events this window does not hear
  // while it works with the other server. Ask for it after that server's turns instead, at most every 3 minutes, as
  // the server part refreshes after its own turns.
  Server.OnEvent("session.execution.", { allServers: true }).Connect(
    (event) => {
      if (!isTurnEnd(event.type, event.data)) return;
      const key = event.server ?? event.serverId;
      const source = store.source(key);
      if (source === key || !store.canRefresh(source, Date.now())) return;
      task.spawn(() => store.refresh(source, false));
    },
  );

  // Fetch again once a server comes back: its part may have restarted, or events were missed while it was away.
  Server.Connected.Connect((up) => {
    if (!up) return;
    store.invalidate();
    changed.Fire();
  });
  Servers.Changed.Connect(() => changed.Fire());
  I18n.Changed.Connect(() => changed.Fire());

  // Redraw the pill when its model may have changed: another session, a pick in the composer's model picker, or the
  // routed session running on another model. `Sessions.Changed` fires on every streamed step, so compare first.
  const routedModel = () => {
    const session = Sessions.Routed();
    return session
      ? `${session.id}:${session.providerId}/${session.modelId}`
      : "";
  };
  let lastModel = routedModel();
  const modelMayHaveChanged = () => {
    lastModel = routedModel();
    changed.Fire();
  };
  Sessions.RoutedChanged.Connect(modelMayHaveChanged);
  Composer.PickerChanged.Connect((picker) => {
    if (!picker) modelMayHaveChanged();
  });
  Sessions.Changed.Connect(() => {
    if (routedModel() !== lastModel) modelMayHaveChanged();
  });

  const timer = setInterval(() => changed.Fire(), TICK_MS);
  ctx.Disposing.Connect(() => clearInterval(timer));

  ctx.AddCommand({
    id: "show",
    title: t("command.show"),
    group: t("command.group"),
    keywords: "usage limits quota",
    slash: { name: "limits" },
    run: () => show(),
  });

  ctx.AddComposerPill({
    id: "usage",
    show: (props) => {
      const key = sessionServer(props.sessionId);
      const source = usageOf(key);
      const session = Sessions.Get(props.sessionId);
      // The composer's picker is the model the next turn runs with; another session's pill keeps that session's.
      const model =
        Sessions.Routed()?.id === props.sessionId ? Composer.Model() : null;
      const view = pillView(
        store.get(source).snapshot,
        model?.providerId ?? session?.providerId,
        model?.modelId ?? session?.modelId,
        Date.now(),
      );
      if (!view) return null;
      const name = sourceName(key, source);
      return {
        label: view.label,
        icon: "gauge",
        tone: view.tone,
        title: name ? `${view.title} · ${name}` : view.title,
        rows: [
          ...view.rows,
          {
            id: "open",
            label: t("pill.open"),
            icon: "expand",
            run: () => show(props.sessionId),
          },
        ],
      };
    },
  });

  const cell = (window: WindowRow | undefined, now: number): UiNode => {
    if (!window)
      return ui.col({ grow: 1, minW: 96 }, [
        ui.text("—", { size: 13, color: "text-weaker" }),
      ]);
    const percent = Math.min(100, Math.max(0, window.percent));
    const reset = formatReset(window.resetsAt, now);
    return ui.col({ grow: 1, minW: 96, gap: 4 }, [
      ui.progressBar({
        w: "full",
        value: percent,
        max: 100,
        height: 4,
        tone: progressTone(window.percent),
        label: `${window.label || "usage"} ${Math.round(window.percent)}%`,
      }),
      ui.row({ gap: 6, align: "center" }, [
        ui.text(`${Math.round(window.percent)}%`, {
          size: 13,
          weight: "medium",
          tabular: true,
          color: percentColor(window.percent),
        }),
        reset
          ? ui.text(`${t("cell.resets")} ${reset}`, {
              size: 12,
              color: "text-weaker",
              noWrap: true,
            })
          : null,
      ]),
    ]);
  };

  const note = (row: UsageTableRow): UiNode =>
    ui.col({ grow: 1, minW: 0 }, [
      ui.text(row.message ?? "", {
        size: 12,
        color: row.failed ? "status-danger" : "text-weak",
        wrap: true,
      }),
    ]);

  const label = (row: UsageTableRow): UiNode =>
    ui.row(
      { w: 190, shrink: false, gap: 4, pl: row.kind === "scoped" ? 14 : 0 },
      [
        ui.text(row.label, {
          size: 13,
          weight: row.kind === "provider" ? "semibold" : "regular",
          color: row.kind === "provider" ? "text-strong" : "text-weak",
          truncate: true,
        }),
        row.product
          ? ui.text(`· ${row.product}`, {
              size: 13,
              color: "text-weak",
              truncate: true,
            })
          : null,
      ],
    );

  const table = (sourceKey: string, now: number): UiNode => {
    const model = buildUsageTable(USAGE_CARDS, store.get(sourceKey).snapshot);
    if (model.rows.length === 0)
      return ui.text(t("dialog.empty"), { size: 13, color: "text-weak" });
    const hasCells = (row: UsageTableRow) => Object.keys(row.cells).length > 0;
    const lines: UiNode[] = [
      ui.row({ key: "head", w: "full", gap: 16, pb: 8 }, [
        ui.row({ w: 190, shrink: false }, [
          ui.text(t("column.provider"), { size: 12, color: "text-weak" }),
        ]),
        ...model.columns.map((column) =>
          ui.col({ grow: 1, minW: 96 }, [
            ui.text(t(COLUMN_KEYS[column]), { size: 12, color: "text-weak" }),
          ]),
        ),
      ]),
    ];
    for (const row of model.rows) {
      if (row.kind === "provider")
        lines.push(ui.divider({ key: `rule:${row.id}` }));
      lines.push(
        ui.row(
          {
            key: row.id,
            w: "full",
            gap: 16,
            py: row.kind === "provider" ? 10 : 6,
            align: "center",
          },
          [
            label(row),
            ...(hasCells(row) || !row.message
              ? model.columns.map((column) => cell(row.cells[column], now))
              : [note(row)]),
          ],
        ),
      );
      if (hasCells(row) && row.message)
        lines.push(
          ui.row({ key: `${row.id}:note`, w: "full", gap: 16, pb: 8 }, [
            ui.row({ w: 190, shrink: false }),
            note(row),
          ]),
        );
    }
    return ui.col({ w: "full", gap: 0 }, lines);
  };

  ctx.AddDialog<{ server?: string }>({
    id: DIALOG,
    title: t("dialog.title"),
    size: "large",
    render: (view, props) => {
      // The session's server, from `show`; the answering server is worked out on every draw, so the dialog follows a
      // fallback to the app's own server that comes after it opened.
      const key = props.data?.server ?? current();
      const sourceKey = usageOf(key);
      return view.Memo(
        DIALOG,
        `${key}:${sourceKey}:${changed.Version()}`,
        () => {
          const now = Date.now();
          const state = store.get(sourceKey);
          const fetched = formatFetchedAt(state.snapshot.fetchedAt);
          const name = sourceName(key, sourceKey);
          const status = fetched
            ? `${t("dialog.fetched")} ${fetched}`
            : state.available === false
              ? t("dialog.unavailable")
              : t("dialog.pending");
          const description = status + (name ? ` · ${name}` : "");
          const body =
            !fetched && state.error
              ? ui.text(state.error, {
                  size: 13,
                  color: "status-danger",
                  wrap: true,
                })
              : table(sourceKey, now);
          return ui.col({ w: "full", h: "full" }, [
            ui.dialogHeader({
              title: t("dialog.title"),
              description,
              closeLabel: t("dialog.close"),
            }),
            ui.col(
              { w: "full", grow: 1, minH: 0, scrollY: true, px: 16, pb: 8 },
              [body],
            ),
            ui.row({ w: "full", px: 16, py: 12, gap: 8, justify: "end" }, [
              ui.button({
                text: t("dialog.refresh"),
                icon: "refresh",
                loading: state.busy,
                disabled: !store.canRefresh(sourceKey, now),
                onPress: view.Handler(() => {
                  task.spawn(() => store.refresh(sourceKey, true));
                }),
              }),
              ui.button({
                text: t("dialog.close"),
                variant: "contrast",
                onPress: view.Handler(() => Dialog.Close()),
              }),
            ]),
          ]);
        },
      );
    },
  });
});
