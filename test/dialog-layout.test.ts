import { describe, expect, test } from "bun:test";
import {
  presentUsageDialog,
  usageCardsMaxHeight,
} from "../src/dialog-layout.ts";

describe("presentUsageDialog", () => {
  test("sets vertical centering after show resets the dialog", () => {
    const calls: string[] = [];
    const dialog = {
      show: (render: () => string) => {
        calls.push(`show:${render()}`);
      },
      set: (options: { size: "medium" | "large"; centered: boolean }) => {
        calls.push(`set:${options.size}:${options.centered}`);
      },
    };

    presentUsageDialog(dialog, () => "usage");
    expect(calls).toEqual(["show:usage", "set:large:true"]);
  });
});

describe("usageCardsMaxHeight", () => {
  test("bounds the cards to the terminal while preserving natural height", () => {
    expect(usageCardsMaxHeight(30)).toBe(22);
    expect(usageCardsMaxHeight(16)).toBe(8);
  });

  test("keeps a minimal viewport on very short terminals", () => {
    expect(usageCardsMaxHeight(8)).toBe(3);
    expect(usageCardsMaxHeight(0)).toBe(3);
  });
});
