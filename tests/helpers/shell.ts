// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Runs a bash task the way mise does, in a temp folder holding the task and its helpers, with
// fake commands first on the PATH. Each fake logs its arguments to <name>.log in the folder.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { tempDir, writeIn } from "./fs";

/** A fake command: what it prints, its exit code, and any file it writes (path, then text). */
export interface Fake {
  readonly out?: string;
  readonly code?: number;
  readonly write?: readonly [string, string];
}

/** What a run of the task printed, and how it exited. */
export interface ShellRun {
  readonly dir: string;
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** The text of a fake command: it logs its arguments, writes, prints and exits as told. */
const fakeScript = (dir: string, name: string, fake: Fake): string =>
  [
    "#!/bin/bash",
    `printf '%s\\n' "$*" >> ${JSON.stringify(join(dir, `${name}.log`))}`,
    ...(fake.write ? [`cat > "${fake.write[0]}" <<'FAKE'\n${fake.write[1]}\nFAKE`] : []),
    ...(fake.out === undefined ? [] : [`cat <<'FAKE'\n${fake.out}\nFAKE`]),
    `exit ${fake.code ?? 0}`,
  ].join("\n");

/**
 * Runs `bash <task>` from a temp folder holding copies of the task and the files it sources.
 *
 * @param task The task's path in the repo, such as `.config/mise/tasks/repo/scan`.
 * @param fakes The commands to fake, by name.
 * @param options The task's environment (mise's usage_* values and the like), its arguments, the
 *   bash to run it with (`/bin/bash` for macOS's 3.2), and other files the folder holds.
 */
export const runTask = (
  task: string,
  fakes: Readonly<Record<string, Fake>>,
  {
    env = {},
    args = [],
    shell = "bash",
    files = {},
  }: {
    env?: Readonly<Record<string, string>>;
    args?: readonly string[];
    shell?: string;
    files?: Readonly<Record<string, string>>;
  } = {},
): ShellRun => {
  const dir = tempDir(files);
  for (const file of [task, ".config/mise/tasks/lib/task.sh"]) {
    writeIn(dir, file, "");
    copyFileSync(file, join(dir, file));
  }
  for (const [name, fake] of Object.entries(fakes)) {
    writeIn(dir, `bin/${name}`, fakeScript(dir, name, fake));
    chmodSync(join(dir, "bin", name), 0o755);
  }
  const result = spawnSync(shell, [task, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
      HOME: dir,
      MISE_TASK_NAME: "repo:task",
      ...env,
    },
  });
  return { dir, code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
};
