# AGENTS.md — `@pfoundation/oc2usage`

OpenCode v2 plugin: provider usage limits in the TUI footer and a `/usage` dialog, plus an experimental GUI part for OpenCode Desktop and OpenCode Web (composer pill + `/limits` dialog).

## Commands

```sh
bun install
bun test
bun run typecheck   # tsconfig.json (server/TUI), then src/gui/tsconfig.json (GUI)
bun run build       # scripts/build-gui.ts -> dist/gui/ + scripts/check-gui-bundle.ts
bun run dev:gui     # rebuilds dist/gui/init.js on change
bun run format
bun run pack:check
```

Run `bun test` and `bun run typecheck` before committing. OpenCode loads the server and TUI parts as `.ts` / `.tsx` directly; only the GUI part (`./gui-experimental`) is built. `dist/` is gitignored, and `prepack` builds it for `npm pack` / `npm publish`.

The GUI part is a Psychoscript plugin folder (contract `1.22`, `@opencode/plugin/gui-experimental` types, `src/gui/tsconfig.json`): `src/gui/plugin.toml` plus `src/gui/init.ts`, which esbuild bundles with the pure modules it imports into one CommonJS ES2021 `dist/gui/init.js`, the form Desktop, Web and remote servers all load. Only `@opencode/plugin`, `@opencode/ui`, `@rune/ui` and `@rune/signal` are host modules; take them with `require(...)` and export with `module.exports = plugin.defineWindow(...)`. Code under `src/gui/` must import only the pure modules (`format.ts`, `turn.ts`, `usage-providers.ts`, `usage-table.ts`), never opentui, solid-js or `rpc.ts` (its runtime is not in the host): `check-gui-bundle.ts` fails the build on any other `require`. It calls the server part by id (`Server.RpcAsync("ocUsage", ...)`) and hears `rpc.ocUsage.updated` through `Server.OnEvent`. `events.ts`, `pill.ts`, `source.ts` and `state.ts` stay free of host globals so `bun test` covers them. The TUI uses `@opentui/solid` (per-file pragma). Keep `solid-js` on 1.x (`^1.9.12`); a fresh install otherwise resolves 2.x and breaks the TUI.

## Layout

| Path                          | Role                                                                 |
| ----------------------------- | -------------------------------------------------------------------- |
| `src/index.ts`                | Server plugin `oc.usage` (`exports` `.`)                             |
| `src/tui.tsx`                 | CLI plugin `oc.usage.cli` (`exports` `./tui`)                        |
| `src/rpc.ts`                  | RPC contract `ocUsage` (`exports` `./rpc`)                           |
| `src/providers.ts`            | Fetch + parse Anthropic/Claude / Grok / Go / Meta / OpenAI / Kimi    |
| `src/format.ts`               | Pure snapshot / footer / dialog helpers                              |
| `src/log.ts`                  | JSONL query/HTTP log helpers                                         |
| `src/gate.ts`                 | Process-wide cache / inflight lock                                   |
| `src/theme.ts`                | Current + legacy OpenCode theme color mapping                        |
| `src/dialog-layout.ts`        | Dialog centering / terminal-relative scroll sizing                   |
| `src/usage-chip.tsx`          | Footer slot                                                          |
| `src/usage-dialog.tsx`        | `/usage` dialog                                                      |
| `src/usage-providers.ts`      | Shared provider card definitions                                     |
| `src/usage-table.ts`          | Table row model / view and sizing helpers                            |
| `src/usage-table.tsx`         | Provider-by-window table rendering                                   |
| `src/sessions.ts`             | Pure session-list helpers                                            |
| `src/turn.ts`                 | Pure turn-end event check (server part and GUI)                      |
| `src/gui/plugin.toml`         | GUI manifest `oc-usage` (built to `dist/gui/`, `./gui-experimental`) |
| `src/gui/init.ts`             | GUI window half: composer pill, `/limits` command and dialog         |
| `src/gui/pill.ts`             | Pure composer pill view (label / tone / rows)                        |
| `src/gui/state.ts`            | Pure per-server usage store: RPC get + `updated` events              |
| `src/gui/source.ts`           | Which server answers: the session's, else the app's own (`local`)    |
| `src/gui/events.ts`           | Server events from all servers, or a remote copy's own               |
| `src/gui/locales/en.json`     | GUI strings (`I18n.T`)                                               |
| `src/gui/icons/gauge.svg`     | Pill icon (`gauge`)                                                  |
| `src/gui/tsconfig.json`       | GUI typecheck (extends `@opencode/plugin/gui-experimental`)          |
| `scripts/build-gui.ts`        | esbuild: `src/gui/` -> `dist/gui/` (manifest version from package)   |
| `scripts/check-gui-bundle.ts` | Fails the build on host-unprovided requires / unreadable files       |
| `test/format.test.ts`         | `bun:test`                                                           |
| `test/go.test.ts`             | Go unified-connection fallback / precedence / expired keys           |
| `test/meta.test.ts`           | Meta SSE extract / parse / footer                                    |
| `test/openai.test.ts`         | wham/usage parse / account id / footer                               |
| `test/kimi.test.ts`           | Kimi usages parse / regional connections / footer                    |
| `test/theme.test.ts`          | Current + legacy theme colors / dialog surface                       |
| `test/sessions.test.ts`       | Session-list helpers                                                 |
| `test/log.test.ts`            | Query log format / path                                              |
| `test/gate.test.ts`           | Process-wide gate coalescing                                         |
| `test/dialog-layout.test.ts`  | Dialog call order / scroll viewport sizing                           |
| `test/usage-table.test.ts`    | Table rows / scoped windows / view and sizing                        |
| `test/gui.test.ts`            | Pill view / usage store / server choice / bundle and manifest checks |

## IDs

| Kind          | ID                             |
| ------------- | ------------------------------ |
| Server plugin | `oc.usage`                     |
| CLI plugin    | `oc.usage.cli`                 |
| RPC           | `ocUsage`                      |
| Command       | `oc.usage.show`                |
| Command       | `oc.usage.sessions` (`ctrl+w`) |
| Slash         | `/usage` (alias `/limits`)     |
| GUI part      | `oc-usage` (`plugin.toml`)     |
| GUI command   | `oc-usage.show` (`/limits`)    |
| GUI pill      | `usage`                        |

## Endpoints

- Anthropic: `https://api.anthropic.com/api/oauth/usage`
- Grok: `https://cli-chat-proxy.grok.com/v1/billing?format=credits`
- OpenCode Go: `https://opencode.ai/zen/go/v1/usage`
- Meta: `POST https://api.meta.ai/v1/responses` (minimal streaming probe, reads only the `response.subscription_usage` SSE event)
- OpenAI: `https://chatgpt.com/backend-api/wham/usage` (ChatGPT OAuth + `ChatGPT-Account-Id` header; windows classified by `limit_window_seconds`)
- Kimi global: `https://api.kimi.ai/coding/v1/usages` (`kimi-code-plan-global`)
- Kimi CN: `https://api.kimi.com/coding/v1/usages` (`kimi-code-plan-cn`)

Tokens come from OpenCode connections (`xai`, `opencode-go` with unified `opencode` fallback, `anthropic`, `meta`, `openai`, `kimi-code-plan-global`, `kimi-code-plan-cn`). Anthropic/OpenAI `type: "key"` credentials skip the endpoint and report `payg` (`isApiKeyCredential` in `src/providers.ts`). Kimi keys are subscription credentials and still fetch usage; env-only `KIMI_API_KEY` is region-ambiguous and requires a saved regional `/connect` credential. Bump `USER_AGENT` in `src/providers.ts` with each release.

## Local load

```jsonc
{
  "plugins": ["/home/ubuntu/dev/oc2Usage"],
}
```

Do not also list this package in `cli.json`. The GUI part needs `bun run build` first. Since OpenCode 2.6.6, Desktop and Web load it from the server a window works with (this machine's service, for a Desktop connected to it) and from the app's own server, after a one-time approval that a changed `dist/gui/` asks for again. The service watches `dist/gui/plugin.toml`; a plugin reload picks up a new export.
