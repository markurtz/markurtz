// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The generators run as real commands in one temp copy of the repo: each one's --check passes on
// the repo and fails once its output is edited by hand. Each row puts its file back.
// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from "vitest";
import { repoCopy } from "@markurtz/testing/fs";

/** Runs a copy's own script with node inside that copy. */
const helper = (dir: string, script: string, args: string[] = []) =>
  spawnSync(process.execPath, [join(dir, script), ...args], { cwd: dir, encoding: "utf8" }).status;

/** A hand edit: one line added to a generated block, or one table row dropped. */
const addLine = (text: string): string => `${text}\n/* a hand edit */\n`;

const dropExtension = (text: string): string => text.replace('"editorconfig.editorconfig",', "");

const inBlock = (text: string): string =>
  text.replace(/(<!-- >>> (?:site|guide):[^>]+-->\n)/, "$1A hand edit.\n");

const dropRow = (text: string): string =>
  text.replace(/(<!-- table:[^>]+-->\n(?:.*\n){2})\|.*\n/, "$1");

describe("the generators", { tags: ["sanity"] }, () => {
  /** Each generator, a file it writes and a hand edit that puts the file out of step. */
  const GENERATORS = [
    ["packages/tokens/src/generate.ts", "packages/tokens/src/tokens.css", addLine],
    [".mise/tasks/repo/lib/readme.ts", "README.md", inBlock],
    [".mise/tasks/repo/lib/readme.ts", "apps/web/src/content/README.md", inBlock],
    [".mise/tasks/repo/lib/readmes.ts", ".github/WORKFLOWS.md", dropRow],
    [".mise/tasks/repo/lib/devcontainer.ts", ".devcontainer/devcontainer.json", dropExtension],
  ] as const;

  let repo = "";
  beforeAll(() => {
    repo = repoCopy(undefined, realpathSync(mkdtempSync(join(tmpdir(), "markurtz-test-"))));
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  test.each(GENERATORS)(
    "%s --check passes on the repo, and fails once %s is edited by hand",
    (script, file, edit) => {
      expect(helper(repo, script, ["--check"])).toBe(0);
      const text = readFileSync(join(repo, file), "utf8");
      onTestFinished(() => writeFileSync(join(repo, file), text));
      writeFileSync(join(repo, file), edit(text));
      expect(readFileSync(join(repo, file), "utf8")).not.toBe(text);
      expect(helper(repo, script, ["--check"])).not.toBe(0);
    },
  );
});
