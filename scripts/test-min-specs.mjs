// Runs each pinned tag's own spec against the MIN build of that pinned source
// (src/<file> replaced by min/<file>@<tag>.min.js in a temp tree). Slow; manual.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { minName } from "./build-min.mjs";

const root = process.cwd() + "/"; // run from the repo root (npm scripts / vitest do)
const pins = JSON.parse(readFileSync(root + "scripts/pins.json", "utf8"));
let failed = 0;
for (const pin of pins) {
  const [file, tag] = pin.split("@");
  const dir = mkdtempSync(join(tmpdir(), "minspec-"));
  mkdirSync(join(dir, "src")); mkdirSync(join(dir, "tests"));
  symlinkSync(root + "node_modules", join(dir, "node_modules"));
  copyFileSync(root + "vitest.config.js", join(dir, "vitest.config.js"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  // other src files a spec imports come from the same tag, unminified; only the entry under test is min
  for (const f of execFileSync("git", ["ls-tree", "--name-only", tag, "src/"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".js")))
    writeFileSync(join(dir, f), execFileSync("git", ["show", `${tag}:${f}`], { cwd: root, encoding: "utf8" }));
  copyFileSync(root + minName(pin), join(dir, "src", file));
  const spec = `tests/${file.replace(/\.js$/, ".test.js")}`;
  let body;
  try { body = execFileSync("git", ["show", `${tag}:${spec}`], { cwd: root, encoding: "utf8" }); }
  catch { console.log(`NO SPEC  ${pin}`); continue; }
  writeFileSync(join(dir, spec), body);
  try {
    const out = execFileSync("npx", ["vitest", "run", spec], { cwd: dir, encoding: "utf8", stdio: "pipe" });
    console.log(`PASS     ${pin}  ${(out.match(/Tests\s+(.*)/) || [])[1] || ""}`);
  } catch (e) { failed++; console.log(`FAIL     ${pin}\n${e.stdout}\n${e.stderr}`); }
}
process.exit(failed ? 1 : 0);
