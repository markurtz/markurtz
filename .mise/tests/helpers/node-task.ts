// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A real git repo for the node tasks' tests, with the tools they run faked: site scripts, a
// vendored one marked skip-checks, a stylesheet and a guide, everything committed.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { readIn, tempDir, writeIn } from "@markurtz/testing/fs";

/** The repo, and a way to run a node task in it as mise does. */
export const nodeTaskRepo = () => {
  const dir = tempDir({
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 2;\n",
    "src/site.css": "a {}\n",
    "src/art/vendored.js": "var x\n",
    "README.md": "A guide.\n",
    ".gitattributes": "src/art/**/*.js skip-checks=true\n",
  });
  for (const task of ["format", "lint"]) {
    mkdirSync(join(dir, ".mise/tasks/node"), { recursive: true });
    copyFileSync(join(".mise/tasks/node", task), join(dir, ".mise/tasks/node", task));
  }
  mkdirSync(join(dir, ".mise/lib"), { recursive: true });
  copyFileSync(".mise/lib/task.sh", join(dir, ".mise/lib/task.sh"));
  // Each fake tool logs its arguments, one run per line.
  for (const tool of ["pnpm", "oxlint"]) {
    writeIn(dir, `bin/${tool}`, `#!/bin/bash\nprintf '%s\\n' "$*" >> "${dir}/${tool}.log"\n`);
    chmodSync(join(dir, "bin", tool), 0o755);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "start");
  /** Runs a node task as mise does, with its usage values. */
  const run = (task: "format" | "lint", env: Record<string, string> = {}) => {
    const done = spawnSync("bash", [`.mise/tasks/node/${task}`], {
      cwd: dir,
      encoding: "utf8",
      env: {
        PATH: `${join(dir, "bin")}${delimiter}${process.env["PATH"]}`,
        HOME: dir,
        MISE_TASK_NAME: `//:node:${task}`,
        ...env,
      },
    });
    const log = task === "format" ? "pnpm.log" : "oxlint.log";
    return {
      code: done.status,
      out: done.stdout,
      ran: existsSync(join(dir, log)) ? readIn(dir, log) : "",
    };
  };
  return { dir, run };
};
