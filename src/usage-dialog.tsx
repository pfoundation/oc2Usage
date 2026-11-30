/** @jsxImportSource @opentui/solid */
import { TextAttributes, type BoxRenderable } from "@opentui/core";
import { usePlugin } from "@opencode/plugin/tui";
import { useTerminalDimensions } from "@opentui/solid";
import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import { usageCardsMaxHeight } from "./dialog-layout.ts";
import {
  asSnapshot,
  canFetch,
  emptySnapshot,
  formatFetchedAt,
  formatReset,
  isFailed,
  isPayg,
  isProviderVisible,
  mergeProvider,
  PAYG_MESSAGE,
  percentTone,
  providerDetailWindows,
  usageBar,
  type ProviderInfo,
  type Snapshot,
} from "./format.ts";
import { Usage } from "./rpc.ts";
import { dialogTheme, themeColors } from "./theme.ts";
import { USAGE_CARDS } from "./usage-providers.ts";
import { UsageTable, UsageTableHeader } from "./usage-table.tsx";
import {
  buildUsageTable,
  nextUsageView,
  usageDialogSize,
  usageTableLayout,
  usageTableViewportHeight,
  type UsageView,
} from "./usage-table.ts";

function readStore<T>(value: T | (() => T)): T {
  return typeof value === "function" ? (value as () => T)() : value;
}

function cardTitle(name: string, provider: ProviderInfo): string {
  const parts = [name];
  if (provider.product && provider.product !== name)
    parts.push(provider.product);
  if (isFailed(provider)) parts.push(provider.error ?? provider.status);
  return parts.join(" · ");
}

function statusMessage(provider: ProviderInfo): string {
  if (provider.status === "missing") return "not connected";
  if (provider.status === "pending") return "loading";
  if (isFailed(provider)) return provider.error ?? provider.status;
  return "No usage data yet";
}

export function UsageDialog() {
  const context = usePlugin();
  const [snapshot, setSnapshot] = context.storage.memory("snapshot", {
    initial: emptySnapshot(),
  });
  const [now, setNow] = createSignal(Date.now());
  const [busy, setBusy] = createSignal(false);
  const colors = () => themeColors(dialogTheme(context.theme));
  const snap = () => asSnapshot(readStore(snapshot));
  const visibleCards = () =>
    USAGE_CARDS.filter((card) => isProviderVisible(snap()[card.key]));
  const dimensions = useTerminalDimensions();
  const cardsMaxHeight = () => usageCardsMaxHeight(dimensions().height);
  const [view, setView] = context.storage.memory("usageView", {
    initial: { view: "table" as UsageView },
  });
  const selectedView = () => readStore(view).view;
  const tableModel = () => buildUsageTable(visibleCards(), snap());
  const [dialogWidth, setDialogWidth] = createSignal(0);
  let root: BoxRenderable | undefined;
  const measuredWidth = () => dialogWidth() || dimensions().width;
  const tableLayout = () =>
    usageTableLayout(measuredWidth(), tableModel().columns.length);
  const tableAvailable = () => tableLayout().mode !== "cards";
  const currentView = (): UsageView =>
    selectedView() === "table" && tableAvailable() ? "table" : "cards";
  const viewportHeight = () =>
    currentView() === "table"
      ? usageTableViewportHeight(dimensions().height)
      : cardsMaxHeight();
  const toggleView = () =>
    setView((draft: { view: UsageView }) => {
      draft.view = nextUsageView(draft.view);
    });

  createEffect(() => {
    const size =
      currentView() === "table"
        ? usageDialogSize(tableModel().columns.length)
        : "large";
    context.ui.dialog.set({ size, centered: true });
  });

  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));

  const write = (next: Snapshot) => {
    setSnapshot((draft: Snapshot) => {
      draft.fetchedAt = next.fetchedAt || draft.fetchedAt;
      draft.grok = mergeProvider(draft.grok, next.grok);
      draft.go = mergeProvider(draft.go, next.go);
      draft.anthropic = mergeProvider(draft.anthropic, next.anthropic);
      draft.meta = mergeProvider(draft.meta, next.meta);
      draft.openai = mergeProvider(draft.openai, next.openai);
      draft.kimi = mergeProvider(draft.kimi, next.kimi);
      draft.kimiCn = mergeProvider(draft.kimiCn, next.kimiCn);
    });
  };

  const refresh = async () => {
    if (busy()) return;
    setBusy(true);
    try {
      write(asSnapshot(await context.client.rpc(Usage).get({ refresh: true })));
    } catch {
      // keep last snapshot
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  };

  const canRefreshNow = () => {
    if (busy()) return false;
    const t = Date.parse(snap().fetchedAt);
    if (!Number.isFinite(t)) return true;
    return canFetch(t, now());
  };

  context.keymap.layer(() => {
    const commands = [];
    if (canRefreshNow()) {
      commands.push({
        id: "oc.usage.refresh",
        title: "Refresh usage",
        bind: "r",
        run: () => void refresh(),
      });
    }
    if (tableAvailable()) {
      commands.push({
        id: "oc.usage.view",
        title:
          selectedView() === "table" ? "Show card view" : "Show table view",
        bind: "v",
        run: toggleView,
      });
    }
    return { mode: "global" as const, priority: 50, commands };
  });

  const toneFg = (percent: number) => {
    const tone = percentTone(percent);
    const c = colors();
    if (tone === "crit") return c.crit;
    if (tone === "warn") return c.warn;
    return c.defaultFg;
  };

  return (
    <box
      ref={(node) => {
        root = node;
        setDialogWidth(node.width);
      }}
      onSizeChange={() => {
        if (root) setDialogWidth(root.width);
      }}
      width="100%"
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      gap={0}
    >
      <box flexDirection="row" justifyContent="space-between" marginBottom={1}>
        <text attributes={TextAttributes.BOLD} fg={colors().defaultFg}>
          Usage limits
        </text>
        <text fg={colors().muted} onMouseUp={() => context.ui.dialog.clear()}>
          esc
        </text>
      </box>
      <Show when={currentView() === "table" && tableModel().columns.length > 0}>
        <UsageTableHeader
          columns={tableModel().columns}
          colors={colors()}
          layout={tableLayout()}
        />
      </Show>
      <scrollbox
        id="usage-cards-scroll"
        focused
        maxHeight={viewportHeight()}
        contentOptions={{ minHeight: 0 }}
        scrollX={false}
        scrollbarOptions={{ visible: false }}
        horizontalScrollbarOptions={{ visible: false }}
      >
        <Show
          when={currentView() === "table"}
          fallback={
            <box gap={1}>
              <Show when={visibleCards().length === 0}>
                <text fg={colors().muted}>No providers connected</text>
              </Show>
              <For each={visibleCards()}>
                {(card) => {
                  const provider = () => snap()[card.key];
                  const rows = () =>
                    providerDetailWindows(provider(), card.labels);
                  return (
                    <box
                      border
                      borderStyle="rounded"
                      borderColor={colors().border}
                      title={cardTitle(card.name, provider())}
                      titleColor={colors().defaultFg}
                      padding={1}
                      gap={0}
                    >
                      <Show
                        when={rows().length > 0}
                        fallback={
                          <text fg={colors().muted}>
                            {isPayg(card.key, provider())
                              ? PAYG_MESSAGE
                              : statusMessage(provider())}
                          </text>
                        }
                      >
                        <box flexDirection="row">
                          <text width={8} fg={colors().muted} wrapMode="none">
                            Window
                          </text>
                          <text width={18} fg={colors().muted} wrapMode="none">
                            Used
                          </text>
                          <text width={8} fg={colors().muted} wrapMode="none">
                            Resets
                          </text>
                        </box>
                        <For each={rows()}>
                          {(row) => (
                            <box flexDirection="row">
                              <text
                                width={8}
                                fg={colors().defaultFg}
                                wrapMode="none"
                              >
                                {row.label}
                              </text>
                              <text
                                width={18}
                                fg={toneFg(row.percent)}
                                wrapMode="none"
                              >
                                {`${usageBar(row.percent)} ${String(Math.round(row.percent)).padStart(3)}%`}
                              </text>
                              <text
                                width={8}
                                fg={colors().muted}
                                wrapMode="none"
                              >
                                {formatReset(row.resetsAt) || "—"}
                              </text>
                            </box>
                          )}
                        </For>
                      </Show>
                    </box>
                  );
                }}
              </For>
            </box>
          }
        >
          <UsageTable
            model={tableModel()}
            colors={colors()}
            now={now()}
            layout={tableLayout()}
          />
        </Show>
      </scrollbox>
      <box flexDirection="row" justifyContent="space-between" marginTop={1}>
        <Show when={snap().fetchedAt}>
          <text fg={colors().muted}>
            Fetched {formatFetchedAt(snap().fetchedAt)}
          </text>
        </Show>
        <Show when={busy()}>
          <text fg={colors().muted}>refreshing...</text>
        </Show>
        <box flexDirection="row" gap={2}>
          <Show when={tableAvailable()}>
            <text fg={colors().defaultFg} onMouseUp={toggleView}>
              v {selectedView() === "table" ? "cards" : "table"}
            </text>
          </Show>
          <Show when={!busy() && canRefreshNow()}>
            <text fg={colors().defaultFg} onMouseUp={() => void refresh()}>
              r <span style={{ fg: colors().muted }}>refresh</span>
            </text>
          </Show>
          <text fg={colors().muted}>↑↓ scroll</text>
        </box>
      </box>
    </box>
  );
}
