// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Renovate merges nothing by itself: every update waits for a person and the required checks, so
// the config holds no rule that turns auto-merge on. Its mise manager reads every tool pin file.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

interface Rule {
  matchPackageNames?: string[];
  matchUpdateTypes?: string[];
  enabled?: boolean;
  automerge?: boolean;
}

/**
 * The config, read whole: JSON5 without its comment lines is YAML (unquoted keys and trailing
 * commas included), so no layout or indentation is assumed.
 */
const config = (): {
  mise: { managerFilePatterns: string[] };
  packageRules: Rule[];
  postUpdateOptions?: string[];
} =>
  parse(
    readFileSync(".github/renovate.json5", "utf8")
      .split("\n")
      .filter((line) => !/^\s*\/\//.test(line))
      .join("\n"),
  );

describe("the Renovate config", { tags: ["smoke"] }, () => {
  test("turns auto-merge on nowhere", () => {
    const text = readFileSync(".github/renovate.json5", "utf8");
    expect(text.split("\n").filter((line) => /^\s*automerge:\s*true\b/.test(line))).toEqual([]);
    expect(config().packageRules.filter((r) => r.automerge === true)).toEqual([]);
  });
});

describe("the Renovate mise manager", { tags: ["sanity"] }, () => {
  test("reads every tool pin file in .mise/conf.d/", () => {
    const patterns = config().mise.managerFilePatterns.map(
      (p) => new RegExp(p.replace(/^\/(.*)\/$/, "$1")),
    );
    const pins = execFileSync("git", ["ls-files", ".mise/conf.d/"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => f.endsWith(".toml"));
    expect(pins.length).toBeGreaterThan(0);
    expect(pins.filter((file) => !patterns.some((p) => p.test(file)))).toEqual([]);
    expect(patterns.some((p) => p.test("tools/manage/.mise/conf.d/media.toml"))).toBe(true);
    expect(patterns.some((p) => p.test(".mise/config.toml"))).toBe(false);
  });
});

describe("the lockfile after an update", { tags: ["sanity"] }, () => {
  test("is deduped, so no package keeps an older copy beside the catalog's", () => {
    expect(config().postUpdateOptions).toContain("pnpmDedupe");
  });
});

describe("the Cooklang parser's pin", { tags: ["sanity"] }, () => {
  test("takes patches only: its minors and majors are turned off", () => {
    const rule = config().packageRules.find((r) =>
      r.matchPackageNames?.includes("@cooklang/cooklang"),
    );
    expect(rule?.matchUpdateTypes?.toSorted()).toEqual(["major", "minor"]);
    expect(rule?.enabled).toBe(false);
  });
});
