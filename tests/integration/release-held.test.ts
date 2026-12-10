// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// N-090: a release stops while a held fact remains in content/ or src/, naming its file and line.
// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const SCRIPT = resolve(".github/scripts/release.mjs");
const repos: string[] = [];
afterEach(() => {
  for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A git repo with these files tracked. */
const repoWith = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), "held-"));
  repos.push(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
};

/** The guard's exit code and what it printed. */
const guard = (dir: string): { code: number | null; out: string } => {
  const run = spawnSync(process.execPath, [SCRIPT, "held"], { cwd: dir, encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr };
};

describe("the release guard for held facts (content-copy N-090)", { tags: ["sanity"] }, () => {
  test("passes when no mark remains", () => {
    const { code, out } = guard(
      repoWith({ "content/a.yaml": "title: Done\n", "src/a.ts": "x;\n" }),
    );
    expect(code).toBe(0);
    expect(out).toContain("No held facts remain");
  });

  test("stops on a guess, a missing fact and a held flag, naming each file and line", () => {
    const { code, out } = guard(
      repoWith({
        "content/a.yaml": "title: A\nyear: ⟦2019⟧\n",
        "src/ui.ts": 'export const s = "[confirm: when]";\n',
        "content/workshop/b.yaml": "tbd:\n  - year\n",
      }),
    );
    expect(code).toBe(1);
    expect(out).toContain("content/a.yaml:2: ⟦2019⟧");
    expect(out).toContain("src/ui.ts:1: [confirm: when]");
    expect(out).toContain("content/workshop/b.yaml:1: tbd:");
  });

  test("skips templates, code marked to skip, and files outside content/ and src/", () => {
    const { code } = guard(
      repoWith({
        "content/posts/_example/index.mdx": "⟦a guess⟧\n",
        "src/marks.ts": "const wrap = (v) => `⟦${v}⟧`; // held-guard: ignore\n",
        "src/held.ts": "// held-guard: ignore-file\nconst re = /⟦([^⟧]*)⟧/;\n",
        "tests/a.test.ts": "[confirm: fixture]\n",
      }),
    );
    expect(code).toBe(0);
  });

  test("runs before a release is prepared", () => {
    const dir = repoWith({ "content/a.yaml": "year: ⟦2019⟧\n" });
    const run = spawnSync(process.execPath, [SCRIPT, "prepare", "1.0.0"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("content/a.yaml:1");
  });
});
