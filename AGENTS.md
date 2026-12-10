# AGENTS.md — `@pfoundation/oc2usage`

OpenCode v2 plugin: provider usage limits in the TUI footer and a `/usage` dialog, plus an experimental OpenCode Desktop part (composer pill + `/usage` dialog).

## Commands

```sh
bun install
bun test
bun run typecheck   # tsconfig.json (server/TUI), then tsconfig.gui.json (Desktop)
bun run build       # vite build -> dist/gui-experimental.cjs + scripts/check-gui-bundle.ts
bun run dev:gui     # vite build --watch
bun run format
bun run pack:check
```

Run `bun test` and `bun run typecheck` before committing. OpenCode loads the server and TUI parts as `.ts` / `.tsx` directly; only the Desktop part (`./gui-experimental`) is built. `dist/` is gitignored, and `prepack` builds it for `npm pack` / `npm publish`.

The Desktop part uses `@opencode/plugin/gui` (DOM Solid, `jsxImportSource: solid-js` via `tsconfig.gui.json`); the TUI uses `@opentui/solid` (per-file pragma). Code under `src/gui*` must import only the pure modules (`format.ts`, `rpc.ts`, `usage-providers.ts`, `usage-table.ts`), never opentui: the `gui()` preset would bundle it, and `check-gui-bundle.ts` fails the build on any module the desktop app does not provide. Keep `solid-js` on 1.x (`^1.9.12`); a fresh install otherwise resolves 2.x and breaks the TUI.

## Layout

| Path                          | Role                                                              |
| ----------------------------- | ----------------------------------------------------------------- |
| `src/index.ts`                | Server plugin `oc.usage` (`exports` `.`)                          |
| `src/tui.tsx`                 | CLI plugin `oc.usage.cli` (`exports` `./tui`)                     |
| `src/rpc.ts`                  | RPC contract `ocUsage` (`exports` `./rpc`)                        |
| `src/providers.ts`            | Fetch + parse Anthropic/Claude / Grok / Go / Meta / OpenAI / Kimi |
| `src/format.ts`               | Pure snapshot / footer / dialog helpers                           |
| `src/log.ts`                  | JSONL query/HTTP log helpers                                      |
| `src/gate.ts`                 | Process-wide cache / inflight lock                                |
| `src/theme.ts`                | Current + legacy OpenCode theme color mapping                     |
| `src/dialog-layout.ts`        | Dialog centering / terminal-relative scroll sizing                |
| `src/usage-chip.tsx`          | Footer slot                                                       |
| `src/usage-dialog.tsx`        | `/usage` dialog                                                   |
| `src/usage-providers.ts`      | Shared provider card definitions                                  |
| `src/usage-table.ts`          | Table row model / view and sizing helpers                         |
| `src/usage-table.tsx`         | Provider-by-window table rendering                                |
| `src/sessions.ts`             | Pure session-list helpers                                         |
| `src/gui.tsx`                 | Desktop GUI part (`exports` `./gui-experimental`, built)          |
| `src/gui/pill.ts`             | Pure composer pill view (label / tone / rows)                     |
| `src/gui/state.ts`            | Window snapshot state: RPC get + `updated` events                 |
| `src/gui/usage-dialog.tsx`    | Desktop `/usage` dialog (table)                                   |
| `src/gui/styles.ts`           | Desktop dialog CSS (`Style`)                                      |
| `scripts/check-gui-bundle.ts` | Fails the build on requires the desktop app does not provide      |
| `vite.config.ts`              | `gui()` preset: `src/gui.tsx` -> `dist/gui-experimental.cjs`      |
| `test/format.test.ts`         | `bun:test`                                                        |
| `test/go.test.ts`             | Go unified-connection fallback / precedence / expired keys        |
| `test/meta.test.ts`           | Meta SSE extract / parse / footer                                 |
| `test/openai.test.ts`         | wham/usage parse / account id / footer                            |
| `test/kimi.test.ts`           | Kimi usages parse / regional connections / footer                 |
| `test/theme.test.ts`          | Current + legacy theme colors / dialog surface                    |
| `test/sessions.test.ts`       | Session-list helpers                                              |
| `test/log.test.ts`            | Query log format / path                                           |
| `test/gate.test.ts`           | Process-wide gate coalescing                                      |
| `test/dialog-layout.test.ts`  | Dialog call order / scroll viewport sizing                        |
| `test/usage-table.test.ts`    | Table rows / scoped windows / view and sizing                     |
| `test/gui.test.ts`            | Pill view / `mergeSnapshot` / bundle require check                |

## IDs

| Kind          | ID                                    |
| ------------- | ------------------------------------- |
| Server plugin | `oc.usage`                            |
| CLI plugin    | `oc.usage.cli`                        |
| RPC           | `ocUsage`                             |
| Command       | `oc.usage.show`                       |
| Command       | `oc.usage.sessions` (`ctrl+w`)        |
| Slash         | `/usage` (alias `/limits`)            |
| GUI part      | takes `oc.usage` (declares none)      |
| GUI command   | `oc.usage.show` (`/usage`)            |
| GUI command   | `oc.usage.limits` (`/limits`, hidden) |
| GUI pill      | `usage`                               |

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

Do not also list this package in `cli.json`. OpenCode Desktop loads the GUI part only from the global `opencode.json(c)` on its own machine, and only after `bun run build`.
