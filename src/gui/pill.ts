import {
  footerView,
  formatReset,
  isFailed,
  isPayg,
  isStale,
  PAYG_MESSAGE,
  percentTone,
  providerDetailWindows,
  usageKindFromProviderID,
  type Snapshot,
} from "../format.ts";
import { USAGE_CARDS } from "../usage-providers.ts";

/** The tones OpenCode Desktop gives composer pills and their rows. */
export type PillTone = "success" | "warning" | "danger";

export type PillRow = {
  id: string;
  label: string;
  detail?: string;
  tone?: PillTone;
};

export type PillView = {
  /** The capsule text, as the TUI footer chip shows it, e.g. `claude 8/28%`. */
  label: string;
  tone?: PillTone;
  /** The menu heading, e.g. `Anthropic · Claude`. */
  title: string;
  rows: PillRow[];
};

/** Warning from 70%, danger from 90%, as the TUI colors usage. */
export function pillTone(percent: number | undefined): PillTone | undefined {
  if (typeof percent !== "number") return undefined;
  const tone = percentTone(percent);
  if (tone === "crit") return "danger";
  if (tone === "warn") return "warning";
  return undefined;
}

/**
 * The composer pill for the session's model: the footer chip's text, colored by the highest window, with every
 * reported window of that provider as a menu row. Undefined when the provider has no usage to show.
 */
export function pillView(
  snapshot: Snapshot,
  providerID: string | undefined,
  modelID: string | undefined,
  now = Date.now(),
): PillView | undefined {
  const view = footerView(snapshot, providerID, now, modelID);
  if (!view) return undefined;
  const kind = usageKindFromProviderID(providerID);
  const card = USAGE_CARDS.find((item) => item.key === kind);
  if (!kind || !card) return undefined;
  const provider = snapshot[kind];

  const title = [card.name];
  if (provider.product && provider.product !== card.name)
    title.push(provider.product);
  if (isStale(snapshot, now)) title.push("stale");

  const rows: PillRow[] = providerDetailWindows(provider, card.labels).map(
    (row) => {
      const reset = formatReset(row.resetsAt, now);
      return {
        id: `${row.id}:${row.label}`,
        label: `${row.label || "usage"} ${Math.round(row.percent)}%`,
        detail: reset ? `resets ${reset}` : undefined,
        tone: pillTone(row.percent),
      };
    },
  );
  if (isPayg(kind, provider)) rows.push({ id: "payg", label: PAYG_MESSAGE });
  if (isFailed(provider))
    rows.push({
      id: "error",
      label: provider.error ?? provider.status,
      tone: "danger",
    });

  return {
    label: `${view.name} ${view.percents}`,
    tone: view.failed ? "danger" : pillTone(view.maxPercent),
    title: title.join(" · "),
    rows,
  };
}
