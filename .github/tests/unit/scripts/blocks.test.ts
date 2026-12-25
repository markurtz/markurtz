// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stage lists ci.yml runs: which changed blocks each stage job fans out over, from the change
// filters that matched and the tasks each block has.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  CONTENT_SKIPS,
  E2E_BUILDS,
  JOBS,
  SKIPS,
  blockOf,
  main,
  readBlocks,
  stageLines,
} from "../../../scripts/blocks.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir } from "@markurtz/testing/fs";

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

/** Task files: web's lint calls the node toolchain through its run line; the packages' through the
 * shared script; docs' doesn't. */
const FILES: Record<string, string> = {
  "repo/lint": "lychee",
  "repo/test": "vitest",
  "run: bash lint.sh": "run: bash lint.sh",
  ".mise/lib/ts/lint.sh": "mise run //:node:lint",
  "web/scan": "",
  "apps/web/.mise/tasks/test": "",
  "web/build": "mise run //:node:lint",
  // A script that imports a node builtin calls no toolchain.
  "docs/lint": 'markdownlint\nimport { readFileSync } from "node:fs";\nconst at = { node: 1 };',
};
const read = (file: string): string => FILES[file] ?? "";
/** The end-to-end folders: the site's, infra's and the joined tests'; the Worker has none. */
const E2E = new Set(["apps/web/tests/e2e", "infra/tests/e2e", "tests/e2e"]);
const exists = (dir: string): boolean => E2E.has(dir);

const lines = (args: string[]): Record<string, string[]> =>
  Object.fromEntries(
    stageLines(readBlocks(TASKS, exists), args, read).map((line) => {
      const [job = "", list = "[]"] = line.split("=");
      return [job, JSON.parse(list) as string[]];
    }),
  );

describe("blockOf", { tags: ["sanity"] }, () => {
  test.each([
    ["//apps/web:lint", { block: "web", verb: "lint" }],
    ["//infra:plan", { block: "infra", verb: "plan" }],
    ["//packages/tokens:test", { block: "packages", verb: "test" }],
    ["//:repo:lint", { block: "repo", verb: "lint" }],
    ["//:node:lint", { block: "node", verb: "lint" }],
    ["//:lint", undefined],
    ["lint", undefined],
  ])("%s", (name, owner) => {
    expect(blockOf(name)).toEqual(owner);
  });
});

describe("readBlocks", { tags: ["sanity"] }, () => {
  test("groups tasks by block, keeping hidden verbs out and what each task runs in", () => {
    const blocks = readBlocks(TASKS, exists);
    expect([...blocks.keys()]).toEqual([
      "repo",
      "web",
      "api",
      "node",
      "docs",
      "infra",
      "tests",
      "packages",
    ]);
    expect(blocks.get("node")).toEqual({ verbs: new Set(), files: ["node/lint"] });
    expect(blocks.get("web")?.verbs).toEqual(new Set(["lint", "scan", "test", "e2e", "build"]));
    expect(blocks.get("api")?.verbs).toEqual(new Set(["test", "build"]));
    expect(blocks.get("tests")?.verbs).toEqual(new Set(["test", "e2e"]));
    expect(blocks.get("web")?.files).toEqual([
      "run: bash lint.sh",
      "web/scan",
      "apps/web/.mise/tasks/test",
      "web/build",
    ]);
    expect(blocks.get("packages")?.files).toEqual([
      'run: bash "$MISE_MONOREPO_ROOT/.mise/lib/ts/lint.sh"',
      ".mise/lib/ts/lint.sh",
    ]);
  });
});

describe("stageLines", { tags: ["sanity"] }, () => {
  test("one line per stage job, in order", () => {
    expect(Object.keys(lines([]))).toEqual(Object.keys(JOBS));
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
    const ci = readFileSync(".github/workflows/ci.yml", "utf8");
    const download =
      /download-artifact@[^\n]+\n\s+if: \$\{\{ ([^\n]+) \}\}\n\s+with:\n\s+name: (\S+)/.exec(ci);
    for (const [block, build] of Object.entries(E2E_BUILDS)) {
      expect(download?.[1]).toContain(`matrix.block == '${block}'`);
      expect(download?.[2]).toBe(`${build}-out`);
    }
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
    expect(CONTENT_SKIPS["manage"]?.({ job: "e2e", clients: true })).toBe(true);
    expect(CONTENT_SKIPS["manage"]?.({ job: "test", clients: false })).toBe(false);
    // Each block it names is one the filters list knows.
    const filters = readFileSync(".github/filters.yml", "utf8");
    for (const block of Object.keys(CONTENT_SKIPS)) expect(filters).toContain(`\n${block}:\n`);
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
    expect(read("docs/lint")).toContain("node:");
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

  test("every skip names a stage job", () => {
    for (const job of Object.keys(SKIPS)) expect(Object.keys(JOBS)).toContain(job);
  });

  test("reads task files from disk by default, and a run line as it is", () => {
    const dir = tempDir({ "a/lint": "mise run //:t:lint\n", "b/lint": "none\n" });
    const blocks = readBlocks([
      { name: "//a:lint", hide: false, source: join(dir, "a/lint") },
      { name: "//b:lint", hide: false, source: join(dir, "b/lint") },
      { name: "//c:lint", hide: false, source: "c.toml", run: ["mise run //:t:lint"] },
      { name: "//:t:lint", hide: true, source: join(dir, "b/lint") },
    ]);
    expect(stageLines(blocks, ['["t"]'])[0]).toBe('quality=["a","c"]');
  });
});

/** Whether a block's end-to-end tests run only by hand, skipped even weekly. */
const byHand = (block = ""): boolean =>
  SKIPS.e2e[block as keyof typeof SKIPS.e2e]?.("weekly") ?? false;

describe("the command line", { tags: ["sanity"] }, () => {
  test("prints each stage's line for this repo's tasks", () => {
    const printed = captureConsole();
    main(["--all"]);
    expect(printed.log.map((l) => l.split("=")[0])).toEqual(Object.keys(JOBS));
    expect(printed.log[0]).toMatch(/^quality=\[.*"repo".*\]$/);
  });
  test("every end-to-end folder in the repo has an e2e job, unless it runs only by hand", () => {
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
    expect(e2e.toSorted()).toEqual([...new Set(blocks)].filter((b) => !byHand(b)).toSorted());
  });

  test("runs its command line when node runs it as a script", async () => {
    const before = process.argv;
    process.argv = [process.execPath, resolve(".github/scripts/blocks.mjs"), "--all"];
    onTestFinished(() => {
      process.argv = before;
    });
    const printed = captureConsole();
    vi.resetModules();
    await import("../../../scripts/blocks.mjs");
    expect(printed.log).toHaveLength(Object.keys(JOBS).length);
  });
});
