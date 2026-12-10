import type { Context } from "@opencode/plugin/gui";
import { For, Show } from "solid-js";
import { formatFetchedAt, formatReset, type WindowRow } from "../format.ts";
import { USAGE_CARDS } from "../usage-providers.ts";
import {
  buildUsageTable,
  type UsageColumn,
  type UsageTableRow,
} from "../usage-table.ts";
import { pillTone } from "./pill.ts";
import type { UsageState } from "./state.ts";

const COLUMN_KEYS: Record<UsageColumn, string> = {
  rolling: "column.rolling",
  weekly: "column.weekly",
  monthly: "column.monthly",
  other: "column.other",
};

const hasCells = (row: UsageTableRow) => Object.keys(row.cells).length > 0;

function UsageCell(props: { ctx: Context; window?: WindowRow; now: number }) {
  return (
    <td class="oc-usage-cell">
      <Show
        when={props.window}
        fallback={<span class="oc-usage-muted">—</span>}
      >
        {(window) => {
          const reset = () => formatReset(window().resetsAt, props.now);
          const width = () =>
            `${Math.min(100, Math.max(0, window().percent))}%`;
          return (
            <div
              class="oc-usage-window"
              data-tone={pillTone(window().percent) ?? "ok"}
            >
              <div class="oc-usage-bar">
                <div class="oc-usage-fill" style={{ width: width() }} />
              </div>
              <div class="oc-usage-figures">
                <span class="oc-usage-percent">
                  {Math.round(window().percent)}%
                </span>
                <Show when={reset()}>
                  <span class="oc-usage-muted">
                    {props.ctx.t("cell.resets")} {reset()}
                  </span>
                </Show>
              </div>
            </div>
          );
        }}
      </Show>
    </td>
  );
}

/** The Desktop `/limits` dialog: providers as rows, week / 5h / month as columns, as the TUI table shows them. */
export function UsageDialog(props: {
  ctx: Context;
  state: UsageState;
  close: () => void;
}) {
  const ui = props.ctx.ui;
  const t = (key: string) => props.ctx.t(key);
  const table = () => buildUsageTable(USAGE_CARDS, props.state.snapshot());
  const span = () => Math.max(1, table().columns.length);
  const fetched = () => formatFetchedAt(props.state.snapshot().fetchedAt);
  const server = () => props.state.serverName();

  return (
    <ui.Dialog
      title={t("dialog.title")}
      description={
        (fetched()
          ? `${t("dialog.fetched")} ${fetched()}`
          : t("dialog.pending")) + (server() ? ` · ${server()}` : "")
      }
      size="large"
      footer={
        <>
          <ui.Button
            icon="refresh"
            busy={props.state.busy()}
            disabled={!props.state.canRefresh()}
            onClick={() => void props.state.refresh(true)}
          >
            {t("dialog.refresh")}
          </ui.Button>
          <ui.Button variant="contrast" onClick={() => props.close()}>
            {t("dialog.close")}
          </ui.Button>
        </>
      }
    >
      <Show
        when={table().rows.length > 0}
        fallback={<p class="oc-usage-muted">{t("dialog.empty")}</p>}
      >
        <table class="oc-usage-table">
          <thead>
            <tr>
              <th scope="col">{t("column.provider")}</th>
              <For each={table().columns}>
                {(column) => <th scope="col">{t(COLUMN_KEYS[column])}</th>}
              </For>
            </tr>
          </thead>
          <tbody>
            <For each={table().rows}>
              {(row) => (
                <>
                  <tr
                    classList={{
                      "oc-usage-sub": row.kind === "scoped",
                      "oc-usage-failed": row.failed,
                    }}
                  >
                    <th scope="row">
                      {row.label}
                      <Show when={row.product}>
                        <span class="oc-usage-product"> · {row.product}</span>
                      </Show>
                    </th>
                    <Show
                      when={hasCells(row) || !row.message}
                      fallback={
                        <td class="oc-usage-note" colSpan={span()}>
                          {row.message}
                        </td>
                      }
                    >
                      <For each={table().columns}>
                        {(column) => (
                          <UsageCell
                            ctx={props.ctx}
                            window={row.cells[column]}
                            now={props.state.now()}
                          />
                        )}
                      </For>
                    </Show>
                  </tr>
                  <Show when={hasCells(row) && row.message}>
                    <tr class="oc-usage-message">
                      <td />
                      <td class="oc-usage-note" colSpan={span()}>
                        {row.message}
                      </td>
                    </tr>
                  </Show>
                </>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </ui.Dialog>
  );
}
