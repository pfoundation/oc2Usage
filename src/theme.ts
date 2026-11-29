import type { RGBA } from "@opentui/core";

export type ThemeColor = string | RGBA;

type ThemeTokens = {
  base?: ThemeColor;
  default?: ThemeColor;
};

export type UsageTheme = {
  text?: ThemeTokens & {
    muted?: ThemeColor;
    subdued?: ThemeColor;
    feedback?: {
      warning?: ThemeTokens;
      error?: ThemeTokens;
    };
  };
  warning?: ThemeColor | { default?: ThemeColor };
  error?: ThemeColor | { default?: ThemeColor };
  danger?: ThemeColor | { default?: ThemeColor };
  border?: ThemeTokens;
  surface?: (name: "dialog") => UsageTheme;
};

function legacyColor(
  value: ThemeColor | { default?: ThemeColor } | undefined,
): ThemeColor | undefined {
  if (value === undefined || typeof value === "string") return value;
  if ("default" in value) return value.default;
  return value as RGBA;
}

/** Map current OpenCode theme tokens, retaining beta-theme fallbacks. */
export function themeColors(theme: UsageTheme): {
  defaultFg?: ThemeColor;
  muted?: ThemeColor;
  warn?: ThemeColor;
  crit?: ThemeColor;
  border?: ThemeColor;
} {
  const defaultFg = theme.text?.base ?? theme.text?.default;
  const muted = theme.text?.muted ?? theme.text?.subdued ?? defaultFg;
  return {
    defaultFg,
    muted,
    warn:
      theme.text?.feedback?.warning?.base ??
      theme.text?.feedback?.warning?.default ??
      legacyColor(theme.warning) ??
      defaultFg,
    crit:
      theme.text?.feedback?.error?.base ??
      theme.text?.feedback?.error?.default ??
      legacyColor(theme.error) ??
      legacyColor(theme.danger) ??
      defaultFg,
    border: theme.border?.base ?? theme.border?.default ?? muted,
  };
}

/** OpenCode dialog overrides live on the dialog surface, not the root theme. */
export function dialogTheme(theme: UsageTheme): UsageTheme {
  return typeof theme.surface === "function" ? theme.surface("dialog") : theme;
}
