/** @jsxImportSource @opentui/solid */
import { For, Show } from "solid-js";
import {
  formatReset,
  percentTone,
  usageBar,
  type WindowRow,
} from "./format.ts";
import type { themeColors } from "./theme.ts";
import {
  USAGE_PROVIDER_COLUMN_WIDTH,
  USAGE_WINDOW_COLUMN_WIDTH,
  type UsageColumn,
  type UsageTableModel,
} from "./usage-table.ts";

type Colors = ReturnType<typeof themeColors>;

const COLUMN_LABELS: Record<UsageColumn, string> = {
  rolling: "5h",
  weekly: "week",
  monthly: "month",
  other: "other",
};

export function UsageTableHeader(props: {
  columns: UsageColumn[];
  colors: Colors;
}) {
  return (
    <box flexDirection="row">
      <text width={USAGE_PROVIDER_COLUMN_WIDTH} fg={props.colors.muted}>
        Provider
      </text>
      <For each={props.columns}>
        {(column) => (
          <text width={USAGE_WINDOW_COLUMN_WIDTH} fg={props.colors.muted}>
            {COLUMN_LABELS[column]}
          </text>
        )}
      </For>
    </box>
  );
}

function UsageCell(props: { window?: WindowRow; colors: Colors; now: number }) {
  const toneFg = () => {
    const percent = props.window?.percent ?? 0;
    const tone = percentTone(percent);
    if (tone === "crit") return props.colors.crit;
    if (tone === "warn") return props.colors.warn;
    return props.colors.defaultFg;
  };
  return (
    <Show
      when={props.window}
      fallback={
        <text width={USAGE_WINDOW_COLUMN_WIDTH} fg={props.colors.muted}>
          —
        </text>
      }
    >
      {(window) => (
        <box width={USAGE_WINDOW_COLUMN_WIDTH} flexDirection="column">
          <text fg={toneFg()} wrapMode="none">
            {`${usageBar(window().percent)} ${String(Math.round(window().percent)).padStart(3)}%`}
          </text>
          <text fg={props.colors.muted} wrapMode="none">
            {formatReset(window().resetsAt, props.now) || "—"}
          </text>
        </box>
      )}
    </Show>
  );
}

export function UsageTable(props: {
  model: UsageTableModel;
  colors: Colors;
  now: number;
}) {
  return (
    <Show
      when={props.model.rows.length > 0}
      fallback={<text fg={props.colors.muted}>No providers connected</text>}
    >
      <box flexDirection="column">
        <For each={props.model.rows}>
          {(row) => (
            <box flexDirection="column">
              <box flexDirection="row">
                <text
                  width={USAGE_PROVIDER_COLUMN_WIDTH}
                  fg={row.failed ? props.colors.crit : props.colors.defaultFg}
                  wrapMode="none"
                >
                  {`${row.failed ? "! " : ""}${row.label}`}
                </text>
                <For each={props.model.columns}>
                  {(column) => (
                    <UsageCell
                      window={row.cells[column]}
                      colors={props.colors}
                      now={props.now}
                    />
                  )}
                </For>
              </box>
              <Show when={row.message}>
                <text fg={row.failed ? props.colors.crit : props.colors.muted}>
                  {row.message}
                </text>
              </Show>
            </box>
          )}
        </For>
      </box>
    </Show>
  );
}
