/**
 * Fails when the built `./gui-experimental` folder would not load in OpenCode Desktop or Web: `init.js` requires a
 * module the host does not provide (e.g. an `@opentui/*` import that leaked into a file the GUI shares with the TUI),
 * has a dynamic `import()` or `import.meta`, or a file is over the host's 2 MiB limit, too deep, or of a kind the host
 * does not read. esbuild's `target` keeps the syntax at the host's ES2021.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const DIR = "dist/gui";
const BUNDLE = join(DIR, "init.js");

/** The modules a GUI plugin may `require` (`@opencode/plugin` docs: `require` in opencode.d.ts). */
const PROVIDED = new Set([
  "@opencode/plugin",
  "@opencode/ui",
  "@rune/ui",
  "@rune/signal",
]);

/** What the host reads from a plugin folder, up to three folders deep. */
const READABLE = /\.(toml|js|jsx|ts|tsx|json|html|css|wgsl)$/;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 3;

export function bundleRequires(code: string): string[] {
  const found = new Set<string>();
  for (const match of code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g))
    found.add(match[1]!);
  return [...found].sort();
}

export function unprovidedRequires(code: string): string[] {
  return bundleRequires(code).filter((name) => !PROVIDED.has(name));
}

/** Problems with one file of the folder, by its path relative to the folder. */
export function fileProblems(path: string, bytes: number): string[] {
  const problems: string[] = [];
  const depth = path.split("/").length - 1;
  const icon = /^icons\/.+\.svg$/.test(path);
  if (!icon && !READABLE.test(path))
    problems.push(`${path}: the host does not read this kind of file`);
  if (depth > MAX_DEPTH)
    problems.push(`${path}: deeper than ${MAX_DEPTH} folders`);
  if (bytes > MAX_FILE_BYTES) problems.push(`${path}: over 2 MiB`);
  return problems;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

if (import.meta.main) {
  const problems: string[] = [];
  for (const path of walk(DIR))
    problems.push(...fileProblems(relative(DIR, path), statSync(path).size));

  const code = readFileSync(BUNDLE, "utf8");
  const bad = unprovidedRequires(code);
  if (bad.length > 0)
    problems.push(
      `${BUNDLE} requires modules the host does not provide: ${bad.join(", ")}`,
    );
  if (/\bimport\(/.test(code))
    problems.push(`${BUNDLE} has a dynamic import(); the host loads no chunks`);
  if (/\bimport\.meta\b/.test(code))
    problems.push(`${BUNDLE} uses import.meta; the host runs CommonJS`);

  if (problems.length > 0) {
    for (const problem of problems)
      console.error(`[check-gui-bundle] ${problem}`);
    process.exit(1);
  }
  console.log(
    `[check-gui-bundle] ok: ${bundleRequires(code).join(", ") || "no requires"}`,
  );
}
