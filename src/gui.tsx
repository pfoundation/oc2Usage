import {
  Command,
  ComposerPill,
  Plugin,
  Style,
  type DialogHandle,
} from "@opencode/plugin/gui";
import { pillView } from "./gui/pill.ts";
import { createUsageHub } from "./gui/state.ts";
import { USAGE_STYLES } from "./gui/styles.ts";
import { UsageDialog } from "./gui/usage-dialog.tsx";

/**
 * OpenCode Desktop part (`./gui-experimental`): a composer pill with the session model's usage, as the TUI footer
 * chip shows it, and the `/limits` dialog. Usage comes from the session's own server (its provider connections),
 * else from the desktop app's server. Takes the server part's id, `oc.usage`.
 */
export default Plugin.define({
  i18n: {
    en: {
      "command.show": "Show usage limits",
      "command.group": "Usage",
      "pill.open": "Open usage limits",
      "dialog.title": "Usage limits",
      "dialog.fetched": "Fetched",
      "dialog.pending": "Loading usage…",
      "dialog.refresh": "Refresh",
      "dialog.close": "Close",
      "dialog.empty": "No providers connected",
      "column.provider": "Provider",
      "column.rolling": "5h",
      "column.weekly": "Week",
      "column.monthly": "Month",
      "column.other": "Other",
      "cell.resets": "resets",
    },
  },
  setup(ctx) {
    const usage = createUsageHub(ctx);
    let dialog: DialogHandle | undefined;

    const show = (serverID = ctx.sessions.current()?.server.id) => {
      const state = usage.forServer(serverID);
      void state.refresh(true);
      dialog?.close();
      dialog = ctx.dialogs.open((handle) => (
        <UsageDialog ctx={ctx} state={state} close={handle.close} />
      ));
    };

    ctx.add(Style, USAGE_STYLES);

    ctx.add(Command, () => ({
      id: "show",
      title: ctx.t("command.show"),
      group: ctx.t("command.group"),
      keywords: "usage limits quota",
      slash: { name: "limits" },
      run: () => show(),
    }));

    ctx.add(ComposerPill, {
      id: "usage",
      show: (input) => {
        const model = input.screen.composer.model();
        const state = usage.forServer(input.session.server.id);
        const view = pillView(
          state.snapshot(),
          model?.providerID,
          model?.modelID,
          state.now(),
        );
        if (!view) return undefined;
        return {
          label: view.label,
          icon: "speed-test",
          tone: view.tone,
          title: view.title,
          rows: [
            ...view.rows,
            {
              id: "open",
              label: ctx.t("pill.open"),
              icon: "expand",
              run: () => show(input.session.server.id),
            },
          ],
        };
      },
    });
  },
});
