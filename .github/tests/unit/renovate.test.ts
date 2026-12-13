// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Renovate merges nothing by itself: every update waits for a person and the required checks, so
// the config holds no rule that turns auto-merge on. Its mise manager reads every tool pin file.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("the Renovate config", { tags: ["smoke"] }, () => {
  test("turns auto-merge on nowhere", () => {
    const text = readFileSync(".github/renovate.json5", "utf8");
    expect(text.split("\n").filter((line) => /^\s*automerge:\s*true\b/.test(line))).toEqual([]);
  });
});

describe("the Renovate mise manager", { tags: ["sanity"] }, () => {
  test("reads every tool pin file in .mise/conf.d/", () => {
    const text = readFileSync(".github/renovate.json5", "utf8");
    const block =
      /\n {2}mise: \{\n {4}managerFilePatterns: \[(.*)\],\n {2}\},/.exec(text)?.[1] ?? "";
    const patterns = [...block.matchAll(/"\/(.+?)\/"/g)].map(
      (m) => new RegExp((m[1] ?? "").replaceAll("\\\\", "\\")),
    );
    const pins = execFileSync("git", ["ls-files", ".mise/conf.d/"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => f.endsWith(".toml"));
    expect(pins.length).toBeGreaterThan(0);
    expect(pins.filter((file) => !patterns.some((p) => p.test(file)))).toEqual([]);
    expect(patterns.some((p) => p.test("tools/media/.mise/conf.d/media.toml"))).toBe(true);
    expect(patterns.some((p) => p.test(".mise/config.toml"))).toBe(false);
  });
});

describe("the Cooklang parser's pin", { tags: ["sanity"] }, () => {
  test("takes patches only: its minors and majors are turned off", () => {
    const text = readFileSync(".github/renovate.json5", "utf8");
    const rule = text
      .split(/\n {4}\{\n/)
      .find((r) => r.includes('matchPackageNames: ["@cooklang/cooklang"]'));
    expect(rule).toContain('matchUpdateTypes: ["major", "minor"]');
    expect(rule).toContain("enabled: false");
    expect(rule).not.toMatch(/matchUpdateTypes: \[[^\]]*"patch"/);
  });
});
