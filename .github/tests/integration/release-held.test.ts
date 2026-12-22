// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A release stops while a held fact remains in the site's code, naming its file and line; held
// facts in content (`held --content`) hold the content back instead, never a release.
// Also: a backport copies a release's notes and its compare link from another branch.
// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const guard = (dir: string, ...args: string[]): { code: number | null; out: string } => {
  const run = spawnSync(process.execPath, [SCRIPT, "held", ...args], {
    cwd: dir,
    encoding: "utf8",
  });
  return { code: run.status, out: run.stdout + run.stderr };
};

describe("the release guard for held facts", { tags: ["sanity"] }, () => {
  test("passes when no mark remains", () => {
    const { code, out } = guard(
      repoWith({ "apps/web/src/content/a.yaml": "title: Done\n", "apps/web/src/a.ts": "x;\n" }),
    );
    expect(code).toBe(0);
    expect(out).toContain("No held facts remain");
  });

  test("stops on a guess, a missing fact and a held flag, naming each file and line", () => {
    const { code, out } = guard(
      repoWith({
        "apps/web/src/ui.ts": 'export const s = "[confirm: when]";\nexport const y = "⟦2019⟧";\n',
      }),
    );
    expect(code).toBe(1);
    expect(out).toContain("apps/web/src/ui.ts:1: [confirm: when]");
    expect(out).toContain("apps/web/src/ui.ts:2: ⟦2019⟧");
    expect(out).toContain("before a release");
  });

  test("leaves held facts in content to --content, which holds the content back", () => {
    const dir = repoWith({
      "apps/web/src/content/a.yaml": "title: A\nyear: ⟦2019⟧\n",
      "apps/web/src/content/workshop/b.yaml": "tbd:\n  - year\n",
      "apps/web/src/ui.ts": 'export const s = "[confirm: when]";\n',
    });
    const code = guard(dir);
    expect(code.code).toBe(1);
    expect(code.out).not.toContain("apps/web/src/content/");
    const content = guard(dir, "--content");
    expect(content.code).toBe(1);
    expect(content.out).toContain("apps/web/src/content/a.yaml:2: ⟦2019⟧");
    expect(content.out).toContain("apps/web/src/content/workshop/b.yaml:1: tbd:");
    expect(content.out).not.toContain("ui.ts");
    expect(content.out).toContain("before content goes live");
    expect(guard(repoWith({ "apps/web/src/content/a.yaml": "year: ⟦2019⟧\n" })).code).toBe(0);
  });

  test("skips templates, code marked to skip, and files outside src/content/ and src/", () => {
    const { code } = guard(
      repoWith({
        "apps/web/src/content/blog/posts/_example/body.md": "⟦a guess⟧\n",
        "apps/web/src/marks.ts": "const wrap = (v) => `⟦${v}⟧`; // held-guard: ignore\n",
        "apps/web/src/held.ts": "// held-guard: ignore-file\nconst re = /⟦([^⟧]*)⟧/;\n",
        "tests/a.test.ts": "[confirm: fixture]\n",
      }),
    );
    expect(code).toBe(0);
  });

  test("skips the READMEs that explain the marks", () => {
    const { code } = guard(
      repoWith({
        "apps/web/src/content/README.md":
          "| `⟦text⟧` | a guess |\n| `[confirm what]` | missing |\n",
      }),
    );
    expect(code).toBe(0);
  });

  test("passes on this repo's own tree, so the release job can open its pull request", () => {
    const run = spawnSync(process.execPath, [SCRIPT, "held"], { encoding: "utf8" });
    expect(run.stdout + run.stderr).toContain("No held facts remain");
    expect(run.status).toBe(0);
  });

  test("runs before a release is prepared", () => {
    const dir = repoWith({ "apps/web/src/a.ts": 'export const year = "⟦2019⟧";\n' });
    const run = spawnSync(process.execPath, [SCRIPT, "prepare", "1.0.0"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("apps/web/src/a.ts:1");
  });
});

/** A changelog with these released sections and link lines. */
const changelog = (sections: string, links: string): string =>
  `# Changelog\n\n## [Unreleased]\n\n${sections}[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n${links}`;

describe("backporting a release's notes", { tags: ["sanity"] }, () => {
  test("copies the version's section and its link line, and no line that only looks like it", () => {
    const dir = repoWith({ "CHANGELOG.md": changelog("", "") });
    const git = (...args: string[]): string =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", ...args], {
        cwd: dir,
        encoding: "utf8",
      });
    git("commit", "-qm", "base");
    git("checkout", "-qb", "rel");
    writeFileSync(
      join(dir, "CHANGELOG.md"),
      changelog(
        "## [1.0.1] - 2026-01-02\n\n- Fixed a thing.\n\n",
        "[1x0x1]: https://example.test/decoy\n[1.0.1]: https://example.test/compare/v1.0.0...v1.0.1\n",
      ),
    );
    git("commit", "-qam", "release");
    git("checkout", "-q", "-");
    const run = spawnSync(process.execPath, [SCRIPT, "backport", "1.0.1", "rel"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const text = readFileSync(join(dir, "CHANGELOG.md"), "utf8");
    expect(text).toContain("## [1.0.1] - 2026-01-02\n\n- Fixed a thing.");
    expect(text).toContain(
      "[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n[1.0.1]: https://example.test/compare/v1.0.0...v1.0.1\n",
    );
    expect(text).not.toContain("decoy");
  });
});
