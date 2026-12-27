// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stage lists ci.yml runs: which changed blocks each stage job fans out over, from the change
// filters that matched and the tasks each block has.
import { execFileSync } from "node:child_process";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { main } from "../../../scripts/blocks.mjs";
import { asCommand } from "../../helpers/script";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { inDir, repoFile, tempDir } from "@markurtz/testing/fs";

/** The stage jobs, in the order ci.yml runs them. */
const STAGES = ["quality", "security", "test", "build", "e2e"];

/** A task list as `mise tasks ls --json --all --hidden` gives it. */
const TASKS = [
  { name: "//:build", hide: false, source: "config.toml" },
  { name: "//:repo:lint", hide: false, source: "repo/lint" },
  { name: "//:repo:test", hide: false, source: "repo/test" },
  { name: "//apps/web:lint", hide: false, source: "web/config.toml", run: ["bash lint.sh"] },
  { name: "//apps/web:scan", hide: false, source: "web/scan" },
  { name: "//apps/web:test", hide: false, source: "apps/web/.mise/tasks/test" },
  { name: "//apps/api:test", hide: false, source: "apps/api/.mise/config.toml" },
  { name: "//apps/api:build", hide: false, source: "apps/api/.mise/tasks/build" },
  { name: "//apps/web:build", hide: false, source: "web/build" },
  { name: "//:node:lint", hide: true, source: "node/lint" },
  { name: "//docs:lint", hide: false, source: "docs/lint" },
  { name: "//infra:lint", hide: false, source: "infra/lint" },
  { name: "//infra:test", hide: false, source: "infra/.mise/tasks/test" },
  { name: "//infra:build", hide: false, source: "infra/build" },
  { name: "//tests:test", hide: false, source: "tests/.mise/tasks/test" },
  {
    name: "//packages/tokens:lint",
    hide: false,
    source: "tokens/config.toml",
    run: ['bash "$MISE_MONOREPO_ROOT/.mise/lib/ts/lint.sh"'],
  },
];

/**
 * The files the tasks above run. Web's lint calls the node toolchain through its run line, and
 * the packages' through the shared script; docs' only imports a node builtin, which calls no
 * toolchain. The site, infra and the joined tests have end-to-end folders; the Worker has none.
 */
const FILES: Record<string, string> = {
  "repo/lint": "lychee",
  "repo/test": "vitest",
  "lint.sh": "mise run //:node:lint",
  ".mise/lib/ts/lint.sh": "mise run //:node:lint",
  "web/scan": "",
  "apps/web/.mise/tasks/test": "",
  "apps/api/.mise/tasks/build": "",
  "web/build": "mise run //:node:lint",
  "node/lint": "",
  "docs/lint": 'markdownlint\nimport { chmodSync } from "node:fs";\nconst at = { node: 1 };',
  "infra/lint": "",
  "infra/.mise/tasks/test": "",
  "infra/build": "",
  "tests/.mise/tasks/test": "",
  "apps/web/tests/e2e/.keep": "",
  "infra/tests/e2e/.keep": "",
  "tests/e2e/.keep": "",
  "tools/manage/.mise/tasks/test": "",
  "tools/manage/tests/e2e/.keep": "",
};

/** A repo holding those files, and a `mise` that lists the tasks given; the test runs inside it. */
const repoOf = (tasks: readonly object[]): void => {
  const dir = tempDir({
    ...FILES,
    "tasks.json": JSON.stringify(tasks),
    "bin/mise": '#!/bin/sh\ncat "$(dirname "$0")/../tasks.json"\n',
  });
  chmodSync(join(dir, "bin/mise"), 0o755);
  withEnv({ PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}` });
  inDir(dir);
};

/** What the command line prints for the arguments, as each stage job's list. */
const printedBy = (args: string[]): Record<string, string[]> => {
  const printed = captureConsole();
  main(args);
  return Object.fromEntries(
    printed.log.map((line) => {
      const [job = "", list = "[]"] = line.split("=");
      return [job, JSON.parse(list) as string[]];
    }),
  );
};

/** The same, in a repo with the tasks above. Each call starts from a clean capture. */
const lines = (args: string[]): Record<string, string[]> => {
  repoOf(TASKS);
  return printedBy(args);
};

/** The stage lists for a change to the Site manager, which has a lint, tests and browser tests. */
const manageLines = (...args: string[]): Record<string, string[]> => {
  repoOf([
    { name: "//tools/manage:test", hide: false, source: "tools/manage/.mise/tasks/test" },
    { name: "//tools/manage:lint", hide: false, source: "repo/lint" },
  ]);
  return printedBy(['["manage"]', ...args]);
};

describe("the stage lines", { tags: ["sanity"] }, () => {
  test("one line per stage job, in order", () => {
    expect(Object.keys(lines([]))).toEqual(STAGES);
  });

  test("a changed block runs in each stage it has every verb for", () => {
    expect(lines(['["web"]'])).toEqual({
      quality: ["web"],
      security: ["web"],
      test: ["web"],
      build: ["web"],
      e2e: ["web"],
    });
    expect(lines(['["repo"]'])).toEqual({
      quality: ["repo"],
      security: [],
      test: ["repo"],
      build: [],
      e2e: [],
    });
  });

  test("end to end runs each project with end-to-end tests, built or not", () => {
    expect(lines(['["tests", "api"]'])).toMatchObject({ build: ["api", "web"], e2e: ["tests"] });
  });

  test("an e2e block that tests another's build builds it too, changed or not", () => {
    expect(lines(['["tests"]'])).toMatchObject({ build: ["web"], e2e: ["tests"] });
    expect(lines(['["tests", "web"]'])).toMatchObject({ build: ["web"], e2e: ["tests", "web"] });
    // ci.yml's e2e job downloads that build for the block: the two must agree.
    const ci = repoFile(".github/workflows/ci.yml");
    const download =
      /download-artifact@[^\n]+\n\s+if: \$\{\{ ([^\n]+) \}\}\n\s+with:\n\s+name: (\S+)/.exec(ci);
    expect(download?.[1]).toContain("matrix.block == 'tests'");
    expect(download?.[2]).toBe("web-out");
  });

  test("content alone leaves out the joined tests, unless the client pages' content changed", () => {
    const changed = '["tests", "web"]';
    expect(lines([changed, "--level=smoke", "--content-only"])).toEqual({
      quality: ["web"],
      security: ["web"],
      test: ["web"],
      build: ["web"],
      e2e: ["web"],
    });
    expect(lines([changed, "--level=smoke", "--content-only", "--clients"])).toMatchObject({
      test: ["tests", "web"],
      e2e: ["tests", "web"],
    });
    // Without the flag nothing is left out, whatever the level.
    expect(lines([changed, "--level=smoke"]).e2e).toEqual(["tests", "web"]);
    expect(lines([changed, "--clients"]).e2e).toEqual(["tests", "web"]);
  });

  test("content alone keeps the Site manager's checks and leaves out its browser tests", () => {
    expect(manageLines()).toMatchObject({ quality: ["manage"], test: ["manage"], e2e: ["manage"] });
    for (const args of [["--content-only"], ["--content-only", "--clients"]])
      expect(manageLines(...args)).toMatchObject({
        quality: ["manage"],
        test: ["manage"],
        e2e: [],
      });
    // Each block content alone leaves something out of is one the filters list knows.
    const filters = repoFile(".github/filters.yml");
    for (const block of ["tests", "manage"]) expect(filters).toContain(`\n${block}:\n`);
  });

  test("all, or --all, marks every app block changed, sorted", () => {
    const every = {
      quality: ["docs", "infra", "packages", "repo", "web"],
      security: ["web"],
      test: ["api", "infra", "repo", "tests", "web"],
      e2e: ["tests", "web"],
    };
    expect(lines(['["all"]'])).toMatchObject(every);
    expect(lines(["--all", "[]"])).toMatchObject(every);
    expect(lines(["--all"])).toMatchObject(every);
  });

  test("a toolchain change marks the blocks whose tasks call it, and never runs alone", () => {
    expect(lines(['["node"]']).quality).toEqual(["packages", "web"]);
    expect(lines(["[]"]).quality).toEqual([]);
    // docs' lint only imports a node: builtin, which is no call of the node toolchain.
    expect(FILES["docs/lint"]).toContain("node:");
    expect(lines(['["node"]']).quality).not.toContain("docs");
  });

  test("infra skips the build stage, and end to end until the nightly run", () => {
    for (const level of ["sanity", "regression"])
      expect(lines([`--level=${level}`, '["infra"]'])).toEqual({
        quality: ["infra"],
        security: [],
        test: ["infra"],
        build: [],
        e2e: [],
      });
    for (const level of ["nightly", "weekly"])
      expect(lines([`--level=${level}`, '["infra"]'])).toMatchObject({ build: [], e2e: ["infra"] });
    expect(lines(['["infra"]']).e2e).toEqual([]);
  });

  test("a task set in a config file is read by its run line, and a hidden task makes no block run", () => {
    repoOf([
      { name: "//a:lint", hide: false, source: "repo/lint" },
      { name: "//b:lint", hide: false, source: "web/build" },
      { name: "//c:lint", hide: false, source: "c.toml", run: ["mise run //:node:lint"] },
      { name: "//:node:lint", hide: true, source: "node/lint" },
      { name: "//:lint", hide: false, source: "config.toml" },
      { name: "lint", hide: false, source: "config.toml" },
    ]);
    expect(printedBy(['["node"]']).quality).toEqual(["b", "c"]);
  });

  test("the packages run as one block, and a task for a block-only step adds no stage", () => {
    repoOf([
      { name: "//packages/tokens:test", hide: false, source: "repo/test" },
      { name: "//packages/icons:test", hide: false, source: "repo/test" },
      { name: "//infra:plan", hide: false, source: "infra/lint" },
    ]);
    expect(printedBy(["--all"])).toEqual({
      quality: [],
      security: [],
      test: ["packages"],
      build: [],
      e2e: [],
    });
  });
});

describe("the command line", { tags: ["sanity"] }, () => {
  test("prints each stage's line for this repo's tasks", () => {
    const printed = captureConsole();
    main(["--all"]);
    expect(printed.log.map((l) => l.split("=")[0])).toEqual(STAGES);
    expect(printed.log[0]).toMatch(/^quality=\[.*"repo".*\]$/);
  });
  test("every end-to-end folder in the repo has an e2e job by the nightly run", () => {
    const printed = captureConsole();
    main(["--all", "--level=nightly"]);
    const e2e = JSON.parse(printed.log.find((l) => l.startsWith("e2e="))?.slice(4) ?? "[]");
    const folders = execFileSync("git", ["ls-files", "*e2e/*"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map((file) => file.replace(/\/e2e\/.*$/, ""));
    // apps/web/tests → web; tests (the joined tests) → tests.
    const blocks = [...new Set(folders)].map((dir) =>
      dir
        .replace(/\/tests$/, "")
        .split("/")
        .at(-1),
    );
    expect(e2e.toSorted()).toEqual([...new Set(blocks)].toSorted());
  });

  test("runs its command line when node runs it as a script", async () => {
    const { log } = await asCommand("blocks.mjs", ["--all"]);
    expect(log).toHaveLength(STAGES.length);
  });
});
