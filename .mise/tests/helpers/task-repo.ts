// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A real git repo for a task's tests: the task and the shared helpers copied in, the files
// given committed, and each tool the task runs faked, so git picks the task's files as it does
// in the repo and the test reads what each tool was asked to do.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { readIn, tempDir, writeIn } from "@markurtz/testing/fs";

/**
 * The repo, a way to run the task in it as mise does, and what a tool was asked.
 *
 * @param task The task's path in the repo, such as `.mise/tasks/repo/format`.
 * @param files The repo's files, all committed.
 * @param tools The tools to fake, each with the exit code it gives (0 unless said).
 */
export const taskRepo = (
  task: string,
  files: Readonly<Record<string, string>>,
  tools: Readonly<Record<string, number>>,
) => {
  const dir = tempDir(files);
  for (const file of [task, ".mise/lib/task.sh"]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(file, join(dir, file));
  }
  for (const [tool, code] of Object.entries(tools)) {
    writeIn(
      dir,
      `bin/${tool}`,
      `#!/bin/bash\nprintf '%s\\n' "$*" >> "${dir}/${tool}.log"\nexit ${code}\n`,
    );
    chmodSync(join(dir, "bin", tool), 0o755);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  // The fakes and their logs are the test's, not the repo's files.
  writeIn(dir, ".git/info/exclude", "bin/\n*.log\n");
  git("add", "-A");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "start");
  /** Runs the task with mise's usage values and any other environment. */
  const run = (env: Readonly<Record<string, string>> = {}) => {
    const done = spawnSync("bash", [task], {
      cwd: dir,
      encoding: "utf8",
      env: {
        PATH: `${join(dir, "bin")}${delimiter}${process.env["PATH"]}`,
        HOME: dir,
        MISE_TASK_NAME: "//:repo:task",
        MISE_MONOREPO_ROOT: dir,
        ...env,
      },
    });
    return { code: done.status, out: done.stdout, err: done.stderr };
  };
  /** Each run of a tool, as the arguments it got, or none. */
  const asked = (tool: string): string[] =>
    existsSync(join(dir, `${tool}.log`)) ? readIn(dir, `${tool}.log`).trimEnd().split("\n") : [];
  return { dir, run, asked };
};
