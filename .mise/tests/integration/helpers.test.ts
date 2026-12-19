// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The generators run as real commands in a temp copy of the repo: the token and README
// generators' --check pass on the repo and fail once their output is edited by hand.
// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { repoCopy } from "@markurtz/testing/fs";

/** Runs a copy's own script with node inside that copy. */
const helper = (dir: string, script: string, args: string[] = []) =>
  spawnSync(process.execPath, [join(dir, script), ...args], { cwd: dir, encoding: "utf8" }).status;

/** A hand edit: one line added to a generated block, or one table row dropped. */
const addLine = (text: string): string => `${text}\n/* a hand edit */\n`;

const dropExtension = (text: string): string => text.replace('"editorconfig.editorconfig",', "");

const inBlock = (text: string): string =>
  text.replace(/(<!-- >>> site:[^>]+-->\n)/, "$1A hand edit.\n");

const dropRow = (text: string): string =>
  text.replace(/(<!-- table:[^>]+-->\n(?:.*\n){2})\|.*\n/, "$1");

describe("the generators", { tags: ["sanity"] }, () => {
  /** Each generator, a file it writes and a hand edit that puts the file out of step. */
  const GENERATORS = [
    ["packages/tokens/src/generate.ts", "packages/tokens/src/tokens.css", addLine],
    [".mise/tasks/repo/lib/readme.ts", "README.md", inBlock],
    [".mise/tasks/repo/lib/readme.ts", "apps/web/src/content/README.md", addLine],
    [".mise/tasks/repo/lib/readmes.ts", ".github/WORKFLOWS.md", dropRow],
    [".mise/tasks/repo/lib/devcontainer.ts", ".devcontainer/devcontainer.json", dropExtension],
  ] as const;

  test.each(GENERATORS)(
    "%s --check passes on the repo, and fails once %s is edited by hand",
    (script, file, edit) => {
      const repo = repoCopy();
      expect(helper(repo, script, ["--check"])).toBe(0);
      const text = readFileSync(join(repo, file), "utf8");
      writeFileSync(join(repo, file), edit(text));
      expect(readFileSync(join(repo, file), "utf8")).not.toBe(text);
      expect(helper(repo, script, ["--check"])).not.toBe(0);
    },
  );
});
