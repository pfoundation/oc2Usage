import { describe, expect, test } from "bun:test";
import { RGBA } from "@opentui/core";
import { dialogTheme, themeColors } from "../src/theme.ts";

describe("themeColors", () => {
  test("uses current OpenCode base and feedback tokens", () => {
    const base = RGBA.fromHex("#101010");
    const muted = RGBA.fromHex("#505050");
    const warning = RGBA.fromHex("#805000");
    const error = RGBA.fromHex("#a00000");
    const border = RGBA.fromHex("#c0c0c0");
    const theme = {
      text: {
        base,
        muted,
        feedback: {
          warning: { base: warning },
          error: { base: error },
        },
      },
      border: { base: border },
    };

    expect(themeColors(theme)).toEqual({
      defaultFg: base,
      muted,
      warn: warning,
      crit: error,
      border,
    });
  });

  test("retains beta theme fallback compatibility", () => {
    expect(
      themeColors({
        text: { default: "#111111", muted: "#555555" },
        warning: { default: "#aa7700" },
        error: "#aa0000",
        border: { default: "#dddddd" },
      }),
    ).toEqual({
      defaultFg: "#111111",
      muted: "#555555",
      warn: "#aa7700",
      crit: "#aa0000",
      border: "#dddddd",
    });
  });

  test("uses beta nested feedback defaults", () => {
    const colors = themeColors({
      text: {
        default: "#111111",
        feedback: {
          warning: { default: "#aa7700" },
          error: { default: "#aa0000" },
        },
      },
    });

    expect(colors.warn).toBe("#aa7700");
    expect(colors.crit).toBe("#aa0000");
  });

  test("uses the dialog surface when the host supports it", () => {
    const root = { text: { base: "#111111" } };
    const dialog = { text: { base: "#222222" } };
    const withSurface = {
      ...root,
      surface: (name: string) => {
        expect(name).toBe("dialog");
        return dialog;
      },
    };

    expect(dialogTheme(withSurface)).toBe(dialog);
    expect(dialogTheme(root)).toBe(root);
  });
});
