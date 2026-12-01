// Builds min/<name>@<tag>.min.js from src/<name> AS IT WAS AT <tag> (git show),
// never from today's main: the site pins file@tag, behaviour must not change.
// Pins live in scripts/pins.json. Output is committed and immutable (SRI-safe).
// Usage: node scripts/build-min.mjs [--check]   (--check: compare, don't write)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { minify } from "terser";
import { fileURLToPath } from "node:url";

const root = process.cwd() + "/"; // run from the repo root (npm scripts / vitest do)
const pins = JSON.parse(readFileSync(root + "scripts/pins.json", "utf8"));

export const OPTIONS = {
  // No `module`/`toplevel`: some pinned files may be loaded as classic scripts,
  // where top-level names are globals. Only function-local names are mangled;
  // top-level names, exports and sloppy/strict semantics stay as in the source.
  module: false,
  toplevel: false,
  compress: { passes: 2 },
  mangle: true,
  format: { comments: false },
};

export function minName(pin) {
  const [file, tag] = pin.split("@");
  return `min/${file.replace(/\.js$/, "")}@${tag}.min.js`;
}

export async function build(pin) {
  const [file, tag] = pin.split("@");
  const src = execFileSync("git", ["show", `${tag}:src/${file}`], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  const { code } = await minify(src, OPTIONS);
  return code + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  mkdirSync(root + "min", { recursive: true });
  let bad = 0;
  for (const pin of pins) {
    const out = root + minName(pin);
    const code = await build(pin);
    if (check) {
      if (!existsSync(out) || readFileSync(out, "utf8") !== code) { console.error("DIFF", pin); bad++; }
    } else writeFileSync(out, code);
  }
  if (bad) process.exit(1);
  console.log(check ? "min/ matches a fresh build" : `built ${pins.length} files`);
}
