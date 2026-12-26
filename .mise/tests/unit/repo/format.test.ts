// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// repo:format in a real git repo with its tools faked: the generators run first, each formatter
// gets the files of its type and no other, --check turns into each tool's own report flag, a
// type with no file runs no tool, and one tool's failure fails the task after the rest ran.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeIn } from "@markurtz/testing/fs";
import { taskRepo } from "../../helpers/task-repo";

const TASK = ".mise/tasks/repo/format";
const FILES = {
  "README.md": "A guide.\n",
  "ci.yml": "a: 1\n",
  "config.toml": "a = 1\n",
  "run.sh": "echo\n",
  "data.json": "{}\n",
  ".mise/lib/helper.ts": "export {};\n",
  "apps/web/src/a.ts": "export {};\n",
};
const TOOLS = { node: 0, rumdl: 0, yamlfmt: 0, tombi: 0, shfmt: 0, mise: 0 };

describe("repo:format", { tags: ["sanity"] }, () => {
  test("writes: the generators, then each formatter over its own files", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    const format = run();
    expect(format.code).toBe(0);
    expect(asked("node")).toEqual([
      "packages/tokens/src/generate.ts",
      ".mise/tasks/repo/lib/readme.ts",
      ".mise/tasks/repo/lib/readmes.ts",
      ".mise/tasks/repo/lib/devcontainer.ts",
    ]);
    expect(asked("rumdl")).toEqual(["fmt --config .config/rumdl.toml README.md"]);
    expect(asked("yamlfmt")).toEqual(["-conf .config/yamlfmt.yaml ci.yml"]);
    expect(asked("tombi")).toEqual(["format --offline -qq config.toml"]);
    expect(asked("shfmt")).toEqual(["--write .mise/lib/task.sh .mise/tasks/repo/format run.sh"]);
    // JSON and the repo's own helpers: a project's sources are its own task's.
    expect(asked("mise")).toEqual(["run --quiet node:format -- .mise/lib/helper.ts data.json"]);
    expect(format.out.split("\n").filter((line) => line.startsWith("-- "))).toEqual([
      "-- repo: tokens",
      "-- repo: README blocks",
      "-- repo: README tables",
      "-- repo: markdown",
      "-- repo: yaml",
      "-- repo: toml",
      "-- repo: shell",
      "-- repo: dev container",
    ]);
  });

  test("--check only reports, with each tool's own flag for it", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    expect(run({ usage_check: "true" }).code).toBe(0);
    expect(asked("node")).toEqual([
      "packages/tokens/src/generate.ts --check",
      ".mise/tasks/repo/lib/readme.ts --check",
      ".mise/tasks/repo/lib/readmes.ts --check",
      ".mise/tasks/repo/lib/devcontainer.ts --check",
    ]);
    expect(asked("rumdl")).toEqual(["fmt --check --config .config/rumdl.toml README.md"]);
    expect(asked("yamlfmt")).toEqual(["-conf .config/yamlfmt.yaml -lint ci.yml"]);
    expect(asked("tombi")).toEqual(["format --offline -qq --check config.toml"]);
    expect(asked("shfmt")).toEqual(["--diff .mise/lib/task.sh .mise/tasks/repo/format run.sh"]);
    expect(asked("mise")).toEqual([
      "run --quiet node:format --check -- .mise/lib/helper.ts data.json",
    ]);
  });

  test("--changed formats only what differs from HEAD, and a type with nothing runs no tool", () => {
    const { dir, run, asked } = taskRepo(TASK, FILES, TOOLS);
    writeIn(dir, "README.md", "A longer guide.\n");
    writeIn(dir, "new.yml", "b: 2\n");
    expect(run({ usage_changed: "true" }).code).toBe(0);
    expect(asked("rumdl")).toEqual(["fmt --config .config/rumdl.toml README.md"]);
    expect(asked("yamlfmt")).toEqual(["-conf .config/yamlfmt.yaml new.yml"]);
    expect(asked("tombi")).toEqual([]);
    expect(asked("shfmt")).toEqual([]);
    expect(asked("mise")).toEqual([]);
    // The README is what the site blocks are written into, so only that generator runs.
    expect(asked("node")).toEqual([".mise/tasks/repo/lib/readme.ts"]);
  });

  test("with paths or --changed a generator runs only when what it reads or writes is chosen", () => {
    const files = {
      ...FILES,
      "CHANGELOG.md": "# Changelog\n",
      "packages/tokens/tokens.json": "{}\n",
      ".vscode/settings.json": "{}\n",
      ".config/tool.toml": "a = 1\n",
    };
    const one = taskRepo(TASK, files, TOOLS);
    expect(one.run({ usage_paths: "CHANGELOG.md" }).code).toBe(0);
    expect(one.asked("node")).toEqual([]);
    expect(one.asked("rumdl")).toEqual(["fmt --config .config/rumdl.toml CHANGELOG.md"]);
    const each = taskRepo(TASK, files, TOOLS);
    each.run({ usage_paths: "packages/tokens" });
    each.run({ usage_paths: ".vscode", usage_check: "true" });
    each.run({ usage_paths: ".config/tool.toml" });
    expect(each.asked("node")).toEqual([
      "packages/tokens/src/generate.ts",
      ".mise/tasks/repo/lib/devcontainer.ts --check",
      ".mise/tasks/repo/lib/readmes.ts",
    ]);
    // The formatter's config is read by the two generators that format what they write (and is
    // itself listed in a table).
    const config = taskRepo(TASK, { ...files, ".config/oxfmtrc.json": "{}\n" }, TOOLS);
    config.run({ usage_paths: ".config/oxfmtrc.json" });
    expect(config.asked("node")).toEqual([
      "packages/tokens/src/generate.ts",
      ".mise/tasks/repo/lib/readmes.ts",
      ".mise/tasks/repo/lib/devcontainer.ts",
    ]);
    // A deleted file changes a table of files, though no formatter has it to format.
    const gone = taskRepo(TASK, files, TOOLS);
    rmSync(join(gone.dir, ".config/tool.toml"));
    expect(gone.run({ usage_changed: "true" }).code).toBe(0);
    expect(gone.asked("node")).toEqual([".mise/tasks/repo/lib/readmes.ts"]);
    // Nothing changed: nothing runs.
    const same = taskRepo(TASK, files, TOOLS);
    expect(same.run({ usage_changed: "true" }).code).toBe(0);
    expect(same.asked("node")).toEqual([]);
  });

  test("a formatter that fails fails the task, after every other one ran", () => {
    const { run, asked } = taskRepo(TASK, FILES, { ...TOOLS, yamlfmt: 1 });
    expect(run().code).toBe(1);
    expect(asked("shfmt")).toHaveLength(1);
    const node = taskRepo(TASK, FILES, { ...TOOLS, mise: 1 });
    expect(node.run().code).toBe(1);
    expect(node.asked("node").at(-1)).toBe(".mise/tasks/repo/lib/devcontainer.ts");
  });
});
