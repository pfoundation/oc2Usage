import {
  ANTHROPIC_WINDOW_LABELS,
  GO_WINDOW_LABELS,
  GROK_WINDOW_LABELS,
  KIMI_WINDOW_LABELS,
  META_WINDOW_LABELS,
  OPENAI_WINDOW_LABELS,
  type Snapshot,
  type WindowLabels,
} from "./format.ts";

export type UsageCard = {
  key: keyof Pick<
    Snapshot,
    "grok" | "go" | "anthropic" | "meta" | "openai" | "kimi" | "kimiCn"
  >;
  name: string;
  labels: WindowLabels;
};

export const USAGE_CARDS: UsageCard[] = [
  { key: "grok", name: "Grok", labels: GROK_WINDOW_LABELS },
  { key: "go", name: "OpenCode Go", labels: GO_WINDOW_LABELS },
  { key: "anthropic", name: "Anthropic", labels: ANTHROPIC_WINDOW_LABELS },
  { key: "meta", name: "Meta", labels: META_WINDOW_LABELS },
  { key: "openai", name: "OpenAI", labels: OPENAI_WINDOW_LABELS },
  { key: "kimi", name: "Kimi (kimi.ai)", labels: KIMI_WINDOW_LABELS },
  { key: "kimiCn", name: "Kimi (kimi.com)", labels: KIMI_WINDOW_LABELS },
];
