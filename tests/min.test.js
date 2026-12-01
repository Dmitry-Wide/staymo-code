// min/ is committed, immutable output (SRI hashes depend on its exact bytes).
// Needs git tags: CI checks out with fetch-depth: 0.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { minify } from "terser";
import { build, minName } from "../scripts/build-min.mjs";

const pins = JSON.parse(readFileSync("scripts/pins.json", "utf8"));
const path = (p) => p; // cwd = repo root

describe("min/ build", () => {
  it("has exactly one file per pin and nothing else", () => {
    expect(readdirSync(path("min")).sort()).toEqual(pins.map((p) => minName(p).slice(4)).sort());
  });

  it.each(pins)("%s: committed bytes == fresh build, and parses", async (pin) => {
    const committed = readFileSync(path(minName(pin)), "utf8");
    expect(committed).toBe(await build(pin));
    const r = await minify(committed, { compress: false, mangle: false }); // throws on syntax error
    expect(r.code.length).toBeGreaterThan(0);
  });
});
