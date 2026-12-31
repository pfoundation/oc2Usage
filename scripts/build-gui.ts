/**
 * Builds the `./gui-experimental` part into dist/gui/: src/gui/init.ts and the pure modules it imports, bundled into
 * one CommonJS `init.js` with the host modules (`@opencode/*`, `@rune/*`) left as `require` calls, beside
 * `plugin.toml` (its `version` set from package.json), the locales and the icons. Plain CommonJS ES2021 is what
 * OpenCode Desktop, OpenCode Web and a remote server's copy of the plugin all load.
 *
 * `--watch` rebuilds init.js on every source change; rerun it after editing plugin.toml, locales or icons.
 */
import { context, type BuildOptions } from "esbuild";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

export const GUI_SOURCE = "src/gui";
export const GUI_OUT = "dist/gui";

/** `plugin.toml` with its `version` line set to `version`. */
export function manifestWithVersion(manifest: string, version: string): string {
  const line = /^version\s*=\s*"[^"]*"\s*$/m;
  if (!line.test(manifest))
    throw new Error('plugin.toml has no `version = "..."` line');
  return manifest.replace(line, `version = "${version}"`);
}

function copyStatic() {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as {
    version: string;
  };
  const manifest = readFileSync(`${GUI_SOURCE}/plugin.toml`, "utf8");
  writeFileSync(
    `${GUI_OUT}/plugin.toml`,
    manifestWithVersion(manifest, version),
  );
  cpSync(`${GUI_SOURCE}/locales`, `${GUI_OUT}/locales`, { recursive: true });
  cpSync(`${GUI_SOURCE}/icons`, `${GUI_OUT}/icons`, { recursive: true });
}

export const options: BuildOptions = {
  entryPoints: [`${GUI_SOURCE}/init.ts`],
  outfile: `${GUI_OUT}/init.js`,
  bundle: true,
  format: "cjs",
  platform: "neutral",
  target: "es2021",
  external: ["@opencode/*", "@rune/*"],
  charset: "utf8",
  legalComments: "none",
  logLevel: "warning",
  // init.ts imports the shared modules as ESM but exports the window half CommonJS-style (`module.exports = ...`),
  // which the host requires of an entry module. The CommonJS output keeps that assignment as written.
  logOverride: { "commonjs-variable-in-esm": "silent" },
};

if (import.meta.main) {
  const watch = process.argv.includes("--watch");
  rmSync(GUI_OUT, { recursive: true, force: true });
  mkdirSync(GUI_OUT, { recursive: true });
  copyStatic();
  const ctx = await context(options);
  if (watch) {
    await ctx.watch();
    console.log(`[build-gui] watching ${GUI_SOURCE} -> ${GUI_OUT}`);
  } else {
    await ctx.rebuild();
    await ctx.dispose();
    console.log(`[build-gui] built ${GUI_OUT}`);
  }
}
