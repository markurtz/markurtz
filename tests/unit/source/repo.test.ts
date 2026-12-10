// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Rules over the repo's tracked files: no agent instruction files (0.1.0-fixes N-081), nothing
// that invites outside contributions (N-082), no React package (site-source N-091), and the
// Sunday link check covers the site's own address (launch N-092).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const TRACKED = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);

describe("the repo's files", { tags: ["smoke"] }, () => {
  test("0.1.0-fixes N-081: no agent instruction file is tracked", () => {
    const agentFiles =
      /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|(^|\/)\.(claude|cursor|codex|gemini)\/|\.cursorrules$|copilot-instructions\.md$/i;
    expect(TRACKED.filter((f) => agentFiles.test(f))).toEqual([]);
  });

  test("0.1.0-fixes N-082: no file invites outside contributions", () => {
    expect(TRACKED.filter((f) => /(^|\/)CONTRIBUTING(\.md)?$/i.test(f))).toEqual([]);
    const invites =
      /contributions (are )?welcome|pull requests (are )?welcome|feel free to (open|send) a (pr|pull request)/i;
    const docs = TRACKED.filter((f) => f.endsWith(".md") && !f.startsWith("tests/"));
    expect(docs.filter((f) => invites.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  test("site-source N-091: no React package is a dependency", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as Record<
      string,
      Record<string, string> | undefined
    >;
    const deps = Object.keys({ ...pkg["dependencies"], ...pkg["devDependencies"] });
    expect(deps.filter((d) => /(^|\/|-)react(-dom)?$|^@astrojs\/react$/.test(d))).toEqual([]);
  });

  test("launch N-092: the link check excludes nothing on the site's own address", () => {
    const config = readFileSync(".config/lychee.toml", "utf8");
    const excludes = [
      ...(/^exclude = \[([\s\S]*?)^\]/m.exec(config)?.[1] ?? "").matchAll(/"([^"]+)"/g),
    ].map((m) => new RegExp((m[1] as string).replaceAll("\\\\", "\\")));
    expect(excludes.length).toBeGreaterThan(0);
    expect(
      excludes.filter(
        (r) => r.test("https://markurtz.com/") || r.test("https://markurtz.com/about/"),
      ),
    ).toEqual([]);
  });
});
