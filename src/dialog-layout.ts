type DialogPresenter<T> = {
  show: (render: () => T) => void;
  set: (options: { size: "medium" | "large"; centered: boolean }) => void;
};

/** OpenCode show() resets centering, so presentation options must follow it. */
export function presentUsageDialog<T>(
  dialog: DialogPresenter<T>,
  render: () => T,
): void {
  dialog.show(render);
  dialog.set({ size: "large", centered: true });
}

/** Keep the usage header/footer visible and one row of vertical slack. */
export function usageCardsMaxHeight(terminalHeight: number): number {
  return Math.max(3, terminalHeight - 8);
}
