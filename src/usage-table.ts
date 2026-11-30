import {
  isFailed,
  isPayg,
  isProviderVisible,
  PAYG_MESSAGE,
  providerDetailWindows,
  type Snapshot,
  type WindowLabels,
  type WindowRow,
} from "./format.ts";
import type { UsageCard } from "./usage-providers.ts";

export type UsageView = "table" | "cards";
export type UsageColumn = "rolling" | "weekly" | "monthly" | "other";

export const USAGE_PROVIDER_COLUMN_WIDTH = 18;
export const USAGE_WINDOW_COLUMN_WIDTH = 18;
const USAGE_TABLE_CHROME_WIDTH = 10;
const COLUMNS: UsageColumn[] = ["rolling", "weekly", "monthly", "other"];

export type UsageTableRow = {
  id: string;
  label: string;
  cells: Partial<Record<UsageColumn, WindowRow>>;
  message?: string;
  failed: boolean;
};

export type UsageTableModel = {
  columns: UsageColumn[];
  rows: UsageTableRow[];
};

function columnFor(
  row: WindowRow,
  labels: WindowLabels,
): UsageColumn | undefined {
  if (row.id === "rolling" || row.id === "weekly" || row.id === "monthly") {
    return row.id;
  }
  if (row.id === "scoped") return "weekly";
  if (row.id !== "percent") return undefined;
  const label = row.label.toLowerCase();
  if (row.label === labels.rolling || /(?:^|\d)h\b/.test(label))
    return "rolling";
  if (row.label === labels.weekly || /week|7d/i.test(label)) return "weekly";
  if (row.label === labels.monthly || /month|30d/i.test(label))
    return "monthly";
  return "other";
}

export function buildUsageTable(
  cards: UsageCard[],
  snapshot: Snapshot,
): UsageTableModel {
  const rows: UsageTableRow[] = [];
  for (const card of cards) {
    const provider = snapshot[card.key];
    if (!isProviderVisible(provider)) continue;
    const main: UsageTableRow = {
      id: card.key,
      label: card.name,
      cells: {},
      failed: isFailed(provider),
    };
    const subRows: UsageTableRow[] = [];
    const windows = providerDetailWindows(provider, card.labels);
    for (const window of windows) {
      const column = columnFor(window, card.labels);
      if (!column) continue;
      const isSubRow =
        window.id === "scoped" ||
        (window.id === "monthly" && card.labels.monthly === "extra") ||
        (window.id === "percent" && column === "other");
      if (isSubRow) {
        subRows.push({
          id: `${card.key}:${window.id}:${window.label}`,
          label: `  ${window.label || "usage"}`,
          cells: { [column]: window },
          failed: false,
        });
      } else {
        main.cells[column] ??= window;
      }
    }

    if (main.failed) main.message = provider.error ?? provider.status;
    else if (provider.status === "pending") main.message = "loading";
    else if (isPayg(card.key, provider)) main.message = PAYG_MESSAGE;
    else if (windows.length === 0) main.message = "No usage data yet";
    rows.push(main, ...subRows);
  }

  return {
    columns: COLUMNS.filter((column) =>
      rows.some((row) => row.cells[column] !== undefined),
    ),
    rows,
  };
}

export function nextUsageView(view: UsageView): UsageView {
  return view === "table" ? "cards" : "table";
}

export function usageTableWidth(columnCount: number): number {
  return (
    USAGE_PROVIDER_COLUMN_WIDTH +
    USAGE_WINDOW_COLUMN_WIDTH * Math.max(0, columnCount) +
    USAGE_TABLE_CHROME_WIDTH
  );
}

export function usageTableFits(width: number, columnCount: number): boolean {
  return width >= usageTableWidth(columnCount);
}

export function usageTableViewportHeight(terminalHeight: number): number {
  return Math.max(3, terminalHeight - 9);
}
