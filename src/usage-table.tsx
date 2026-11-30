/** @jsxImportSource @opentui/solid */
import { For, Show } from "solid-js";
import {
  formatReset,
  percentTone,
  usageBar,
  type WindowRow,
} from "./format.ts";
import type { themeColors } from "./theme.ts";
import type {
  UsageColumn,
  UsageTableLayout,
  UsageTableModel,
  UsageTableRow,
} from "./usage-table.ts";

type Colors = ReturnType<typeof themeColors>;

const COLUMN_LABELS: Record<UsageColumn, string> = {
  rolling: "5h",
  weekly: "week",
  monthly: "month",
  other: "other",
};

function ruleWidth(columns: UsageColumn[], layout: UsageTableLayout): number {
  return (
    layout.providerWidth + columns.length * (layout.gap + layout.windowWidth)
  );
}

export function UsageTableHeader(props: {
  columns: UsageColumn[];
  colors: Colors;
  layout: UsageTableLayout;
}) {
  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={props.layout.gap}>
        <text width={props.layout.providerWidth} fg={props.colors.muted}>
          Provider
        </text>
        <For each={props.columns}>
          {(column) => (
            <text width={props.layout.windowWidth} fg={props.colors.muted}>
              {COLUMN_LABELS[column]}
            </text>
          )}
        </For>
      </box>
      <text fg={props.colors.muted} wrapMode="none">
        {"─".repeat(ruleWidth(props.columns, props.layout))}
      </text>
    </box>
  );
}

function UsageCell(props: {
  window?: WindowRow;
  colors: Colors;
  now: number;
  layout: UsageTableLayout;
  blank: boolean;
}) {
  const toneFg = () => {
    const tone = percentTone(props.window?.percent ?? 0);
    if (tone === "crit") return props.colors.crit;
    if (tone === "warn") return props.colors.warn;
    return props.colors.defaultFg;
  };
  const reset = () => formatReset(props.window?.resetsAt, props.now);
  const unit = () => {
    const window = props.window;
    if (!window) return "";
    return `${usageBar(window.percent)} ${String(Math.round(window.percent)).padStart(3)}%`;
  };

  if (props.blank) return <box width={props.layout.windowWidth} />;
  return (
    <Show
      when={props.window}
      fallback={
        <text width={props.layout.windowWidth} fg={props.colors.muted}>
          —
        </text>
      }
    >
      <Show
        when={props.layout.mode === "inline"}
        fallback={
          <box width={props.layout.windowWidth} flexDirection="column">
            <text fg={toneFg()} wrapMode="none">
              {unit()}
            </text>
            <Show when={reset()}>
              <text fg={props.colors.muted} wrapMode="none">
                {reset()}
              </text>
            </Show>
          </box>
        }
      >
        <box width={props.layout.windowWidth} flexDirection="row">
          <text fg={toneFg()} wrapMode="none" flexShrink={0}>
            {unit()}
          </text>
          <Show when={reset()}>
            <text
              fg={props.colors.muted}
              wrapMode="none"
              flexShrink={1}
            >{` ${reset()}`}</text>
          </Show>
        </box>
      </Show>
    </Show>
  );
}

function hasCells(row: UsageTableRow, columns: UsageColumn[]): boolean {
  return columns.some((column) => row.cells[column] !== undefined);
}

function UsageRow(props: {
  row: UsageTableRow;
  columns: UsageColumn[];
  colors: Colors;
  now: number;
  layout: UsageTableLayout;
}) {
  const populated = () => hasCells(props.row, props.columns);
  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={props.layout.gap}>
        <text
          width={props.layout.providerWidth}
          fg={props.row.failed ? props.colors.crit : props.colors.defaultFg}
        >
          {props.row.kind === "scoped" ? (
            `  ${props.row.label}`
          ) : (
            <strong>{props.row.label}</strong>
          )}
          <Show when={props.row.product}>
            <span
              style={{ fg: props.colors.muted }}
            >{` · ${props.row.product}`}</span>
          </Show>
        </text>
        <Show
          when={populated()}
          fallback={
            <text
              fg={props.row.failed ? props.colors.crit : props.colors.muted}
            >
              {props.row.message}
            </text>
          }
        >
          <For each={props.columns}>
            {(column) => (
              <UsageCell
                window={props.row.cells[column]}
                colors={props.colors}
                now={props.now}
                layout={props.layout}
                blank={props.row.kind === "scoped" && !props.row.cells[column]}
              />
            )}
          </For>
        </Show>
      </box>
      <Show when={populated() && props.row.message}>
        <text fg={props.row.failed ? props.colors.crit : props.colors.muted}>
          {props.row.message}
        </text>
      </Show>
    </box>
  );
}

export function UsageTable(props: {
  model: UsageTableModel;
  colors: Colors;
  now: number;
  layout: UsageTableLayout;
}) {
  return (
    <Show
      when={props.model.rows.length > 0}
      fallback={<text fg={props.colors.muted}>No providers connected</text>}
    >
      <box flexDirection="column">
        <For each={props.model.rows}>
          {(row) => (
            <UsageRow
              row={row}
              columns={props.model.columns}
              colors={props.colors}
              now={props.now}
              layout={props.layout}
            />
          )}
        </For>
      </box>
    </Show>
  );
}
