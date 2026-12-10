/**
 * Fails when the built `./gui-experimental` bundle requires a module that OpenCode Desktop's windows do not provide,
 * e.g. an `@opentui/*` import that leaked into a file the GUI shares with the TUI. The `gui()` preset bundles every
 * other dependency, so such an import would otherwise ship silently. This plugin has no `main`, so Electron and Node
 * built-ins are not allowed either. Lists from `@opencode/plugin/gui` (`pluginSharedModules`, `pluginWindowModules`).
 */
import { readFileSync } from "node:fs";

const BUNDLE = "dist/gui-experimental.cjs";

const PROVIDED = new Set([
  "effect",
  "@opencode/plugin/gui",
  "@opencode/plugin/gui/main",
  "@opencode/plugin/rpc",
  "@opencode/schema/rpc",
  "@opencode/client",
  "@opencode/client/effect",
  "solid-js",
  "solid-js/web",
  "solid-js/store",
  "@opencode/plugin/gui/file",
  "@opencode/plugin/gui/review",
  "@opencode/plugin/gui/browser",
  "@opencode/client/solid",
]);

export function bundleRequires(code: string): string[] {
  const found = new Set<string>();
  for (const match of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g))
    found.add(match[1]!);
  return [...found].sort();
}

export function unprovidedRequires(code: string): string[] {
  return bundleRequires(code).filter((name) => !PROVIDED.has(name));
}

if (import.meta.main) {
  const code = readFileSync(BUNDLE, "utf8");
  const bad = unprovidedRequires(code);
  if (bad.length > 0) {
    console.error(
      `[check-gui-bundle] ${BUNDLE} requires modules the app does not provide: ${bad.join(", ")}`,
    );
    process.exit(1);
  }
  if (/\bimport\(/.test(code)) {
    console.error(
      `[check-gui-bundle] ${BUNDLE} has a dynamic import(); the app loads no second chunk`,
    );
    process.exit(1);
  }
  console.log(
    `[check-gui-bundle] ok: ${bundleRequires(code).join(", ") || "no requires"}`,
  );
}
