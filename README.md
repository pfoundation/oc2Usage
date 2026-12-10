# `@pfoundation/oc2usage`

OpenCode plugin that shows **provider usage limits** in the TUI footer and a `/usage` dialog, and in OpenCode Desktop as a composer pill and the same dialog (experimental).

![/usage optional card view showing per-provider usage windows](docs/images/usage.png)

Footer examples:

![Footer chip showing Meta usage](docs/images/footer-meta.png)

```text
claude 8/28%
claude ▄/6d▅ 80/60%
claude payg
grok 6d▁ 60%
meta 2/0%
meta payg
openai 12/38%
openai payg
kimi 12/38/50%
kimi-cn 5%
```

## Providers

The plugin reads credentials from OpenCode's own connections (`/connect`). There is no plugin config and no extra keys.

| Provider    | Integration                         | Windows                                                                                                                                                                  |
| ----------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Anthropic   | `anthropic` (OAuth or API key)      | 5h, week, per-model week (Fable/Sonnet/Opus), extra-usage month; the footer shows the session model's week while `/usage` shows all windows; API keys show `claude payg` |
| Grok        | `xai`                               | weekly credits                                                                                                                                                           |
| OpenCode Go | `opencode-go` or unified `opencode` | 5h, week, month; legacy Go connection wins when both exist                                                                                                               |
| Meta        | `meta` (Model API key)              | 5h subscription prompts, week (subscription only; pay-as-you-go shows `meta payg`)                                                                                       |
| OpenAI      | `openai` (ChatGPT OAuth or API key) | 5h, week Codex windows under the ChatGPT plan (classified by window length, so weekly-only plans show correctly); API keys show `openai payg`                            |
| Kimi        | `kimi-code-plan-global` (kimi.ai)   | 5h, legacy plan week, month; subscription API keys fetch quota normally                                                                                                  |
| Kimi CN     | `kimi-code-plan-cn` (kimi.com)      | 5h, legacy plan week, month; independent mainland-China connection and quota                                                                                             |

Unconnected providers are omitted. Kimi requires a saved regional `/connect` credential: both integrations use the same `KIMI_API_KEY` environment variable, so env-only auth cannot identify the correct regional host and is not queried.

## Install

In `opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@pfoundation/oc2usage"],
}
```

Pin a version with `@pfoundation/oc2usage@0.3.1` if you prefer.

The CLI half loads automatically through the package `./tui` export, and OpenCode Desktop loads the `./gui-experimental` export from the same entry. **Do not** also add it to `cli.json`: Desktop reads only `opencode.json`. Restart OpenCode after installing.

### Local checkout

```sh
git clone https://github.com/pfoundation/oc2Usage.git
cd oc2Usage
bun install
bun run build   # dist/gui-experimental.cjs, for OpenCode Desktop only
```

Then:

```jsonc
{
  "plugins": ["/absolute/path/to/oc2Usage"],
}
```

## Usage

The footer chip shows **only the session's current provider**. Percents are joined with `/` in this order: 5h, week, month — e.g. `go 0/0/2%`, `claude 8/28%`. When the session is on Fable (or Fable weekly is present and the model is unknown), the Fable weekly cap is shown instead of the all-models week — e.g. `claude 8/54%`. The `/usage` dialog always shows all reported Anthropic windows under `Anthropic · Claude`.

Unlabeled vertical blocks show **time remaining** until reset (`█` long wait → `▁` reset soon). The 5h block appears at **≥ 75%** used; the weekly block at **≥ 50%**. If both qualify they are joined with `/` — e.g. `claude ▄/6d▅ 80/60%`. The 5h block scales to its window (about 37.5 minutes per step); multi-day blocks show whole days plus an hourly block (`6d▅` = 6 days + ~12h, bare `▅` when under a day).

A failed refresh keeps the last good values. After 10 minutes without a successful fetch the chip is muted. Below 30% usage the chip is dimmed.

`/usage` (alias `/limits`) force-refreshes and opens a vertically centered dialog with the exact fetch time. The default table has providers as rows and week / 5h / month as columns, with scoped limits (Fable, Sonnet, Opus, extra usage) as provider sub-rows. Every populated cell keeps the usage bar and rounded percentage, with the reset beside it when space allows and below it otherwise; unknown resets are omitted. A subtle header rule, compact status rows, and scoped-limit indentation keep the matrix easy to scan. Press `v` (or click the footer control) to switch between table and the original card view; the choice is remembered for the OpenCode process. Dialog width and column layout adapt to the measured terminal, falling back to cards only when the intact usage bars cannot fit. On short terminals, rows or cards scroll with keyboard and mouse input while the title, table header, and refresh controls stay visible. After 3 minutes, `r` refreshes from the dialog. `esc` closes it.

`ctrl+w` opens a session picker (most recent first) and switches to the selected session. Remap or disable in `cli.json` — it overrides the default `input.delete.word.backward` binding:

```jsonc
{
  "keybinds": {
    "oc.usage.sessions": "ctrl+w",
    // "oc.usage.sessions": false,
  },
}
```

## OpenCode Desktop (experimental)

The package's `./gui-experimental` export adds the same data to OpenCode Desktop. It uses the experimental GUI plugin API (`@opencode/plugin/gui`), which may change between releases.

- **Composer pill** above the prompt, for the session's current model: the footer chip's text (`claude 8/28%`, `openai payg`), amber from 70% and red from 90% on the highest window. Click it for every window of that provider with its reset time, and **Open usage limits**. It is hidden for providers the plugin does not track.
- **`/limits`**, also **Show usage limits** in the command palette: force-refreshes and opens a dialog with the table view: providers as rows, week / 5h / month as columns, scoped limits as sub-rows. **Refresh** is available 3 minutes after the last fetch.

Usage comes from the server that runs the session, through its `oc.usage` server part and that server's own provider connections, so a session on a remote OpenCode server shows the remote's quotas (the dialog names the server). When the session's server does not answer the plugin's RPC, e.g. because it does not load the plugin, Desktop's own server answers with the connections on the Desktop machine.

The `ctrl+w` session picker is TUI-only. Desktop follows the same refresh policy: it reads the server part's snapshot and its updates after each turn, and polls nothing itself.

Desktop loads GUI parts only from the global `opencode.json(c)` on the machine that runs it, never from a remote server it connects to: install the plugin there too. **Settings > Extensions > Plugins** lists `oc.usage` with a switch for its GUI. A local checkout needs `bun run build` first (`bun run dev:gui` rebuilds on change, and Desktop reloads the GUI on each rebuild).

## Refresh policy

Usage refreshes after each session turn, at most once every 3 minutes. Idle OpenCode does not poll. Each provider request times out after 15 seconds. OpenCode loads the plugin once per project; those instances share one in-flight fetch and cache so a turn is one HTTP round per process, not per project.

## Privacy

The plugin sends the matching connection token only to that provider's own API host:

- `https://api.anthropic.com/api/oauth/usage`
- `https://cli-chat-proxy.grok.com/v1/billing?format=credits`
- `https://opencode.ai/zen/go/v1/usage`
- `https://api.meta.ai/v1/responses`
- `https://chatgpt.com/backend-api/wham/usage`
- `https://api.kimi.ai/coding/v1/usages`
- `https://api.kimi.com/coding/v1/usages`

Anthropic API keys (`/connect` key or `ANTHROPIC_API_KEY`) have no subscription quota, so no request is made and the footer shows `claude payg`. OpenAI API keys likewise skip the ChatGPT usage endpoint and show `openai payg`; pasted ChatGPT JWT access tokens are treated as OAuth. Kimi For Coding API keys are subscription credentials and are sent only to their saved connection's regional host.

Meta has no quota endpoint: the plugin sends a minimal streaming probe (`muse-spark-1.3`, ~25 tokens) and reads only the `response.subscription_usage` SSE event — the same event Muse Code's `/usage` reads. The completion text is discarded and the response body is never logged. On pay-as-you-go keys there is no subscription event, so the footer shows `meta payg`.

Requests send `User-Agent: usageTrackerWidget/0.3.1`.

The Anthropic OAuth usage endpoint, the Grok billing endpoint, the ChatGPT `wham/usage` endpoint, and the Kimi `/coding/v1/usages` endpoint are undocumented and may change. This plugin is not affiliated with Anthropic, xAI, OpenAI, Meta, Moonshot AI, or OpenCode.

## Compatibility

Built for the OpenCode v2 plugin API. Tested with OpenCode 2.5.1 and `@opencode/plugin` 2.5.1. The Desktop part needs `@opencode/plugin` 2.5 or later; the `beta` dist-tag does not ship the GUI SDK.

## Development

```sh
bun install
bun test
bun run typecheck   # server/TUI, then the Desktop part (tsconfig.gui.json)
bun run build       # vite build -> dist/gui-experimental.cjs, then checks its requires
```

Query log (JSONL), one line per snapshot get and per provider HTTP call:

`~/.local/share/opencode/log/oc-usage.jsonl`

```sh
grep '"kind":"http"' ~/.local/share/opencode/log/oc-usage.jsonl | wc -l
grep '"provider":"anthropic"' ~/.local/share/opencode/log/oc-usage.jsonl
```

Does not include tokens or successful response bodies. Delete the file anytime.

OpenCode loads the server and TUI parts as TypeScript; only the Desktop part is built (`npm pack` and `npm publish` build it through `prepack`). Layout:

| Export               | File                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `.`                  | `src/index.ts` — server plugin `oc.usage`                                |
| `./tui`              | `src/tui.tsx` — CLI plugin `oc.usage.cli`                                |
| `./gui-experimental` | `dist/gui-experimental.cjs`, built from `src/gui.tsx` — Desktop GUI part |
| `./rpc`              | `src/rpc.ts` — RPC contract `ocUsage`                                    |

Other plugins and clients can import the contract:

```ts
import { Usage } from "@pfoundation/oc2usage/rpc";
```

## License

MIT © 2026 P Foundation
