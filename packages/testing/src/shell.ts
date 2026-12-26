// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Runs a bash task the way mise does, in a temp folder holding the task and its helpers, with
// fake commands first on the PATH. Each fake logs its arguments to <name>.log in the folder.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { REPO, tempDir, writeIn } from "./fs.ts";
import { GIT_IDENTITY } from "./git-identity.ts";

/**
 * A fake command: what it prints, its exit code, any file it writes (path, then text), and a
 * signal it kills its caller with. A file it writes may sit in folders, which are made. What it prints and writes is exactly the text given.
 */
export interface Fake {
  readonly out?: string;
  readonly code?: number;
  /** Its exit code when its first argument is one of these, in place of `code`. */
  readonly codeFor?: Readonly<Record<string, number>>;
  readonly write?: readonly [string, string];
  readonly kill?: "TERM" | "KILL";
  /** Variables it logs after its arguments, as ` NAME=value`, when they are set. */
  readonly logs?: readonly string[];
}

/** What a run of the task printed, and how it exited. */
export interface ShellRun {
  readonly dir: string;
  readonly code: number;
  /** The signal that ended it, when one did. */
  readonly signal?: NodeJS.Signals;
  readonly stdout: string;
  readonly stderr: string;
}

/** A word bash reads back exactly: single-quoted, with each quote in it closed and reopened. */
const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * Writes a fake command to bin/: it logs its arguments, writes, prints and exits as told. What it
 * prints and writes sits in files beside it, so no text given can be read as a command.
 */
const writeFake = (dir: string, name: string, fake: Fake): void => {
  const bin = (file: string): string => join(dir, "bin", file);
  if (fake.out !== undefined) writeIn(dir, `bin/${name}.out`, fake.out);
  if (fake.write) writeIn(dir, `bin/${name}.write`, fake.write[1]);
  writeIn(
    dir,
    `bin/${name}`,
    [
      "#!/bin/bash",
      `printf '%s\\n' "$*${(fake.logs ?? [])
        .filter((variable) => /^\w+$/.test(variable))
        .map((variable) => `\${${variable}:+ ${variable}=$${variable}}`)
        .join("")}" >> ${quoted(join(dir, `${name}.log`))}`,
      ...(fake.write
        ? [
            `mkdir -p "$(dirname ${quoted(fake.write[0])})"`,
            `cat ${quoted(bin(`${name}.write`))} > ${quoted(fake.write[0])}`,
          ]
        : []),
      ...(fake.out === undefined ? [] : [`cat ${quoted(bin(`${name}.out`))}`]),
      ...(fake.kill ? [`kill -${fake.kill} "$PPID"`] : []),
      ...Object.entries(fake.codeFor ?? {}).map(
        ([first, code]) => `if [ "\${1:-}" = ${quoted(first)} ]; then exit ${code}; fi`,
      ),
      `exit ${fake.code ?? 0}`,
    ].join("\n"),
  );
  chmodSync(bin(name), 0o755);
};

/**
 * Runs `bash <task>` from a temp folder holding copies of the task and the files it sources.
 *
 * @param task The task's path in the repo, such as `.mise/tasks/repo/scan`.
 * @param fakes The commands to fake, by name.
 * The task's environment is small and its own: the fakes first on the PATH, the temp folder as
 * HOME, mise's variables and the test git identity, then what `env` adds.
 *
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
  for (const file of [task, ".mise/lib/task.sh"]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(REPO, file), join(dir, file));
  }
  for (const [name, fake] of Object.entries(fakes)) writeFake(dir, name, fake);
  const result = spawnSync(shell, [task, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
      HOME: dir,
      // A task's own git commands never guess an identity from the hostname (git-identity.ts).
      ...GIT_IDENTITY,
      MISE_TASK_NAME: "//:repo:task",
      MISE_MONOREPO_ROOT: dir,
      ...env,
    },
  });
  // A shell that couldn't start has no output: its error says why.
  return {
    dir,
    code: result.status ?? 1,
    ...(result.signal ? { signal: result.signal } : {}),
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? result.error?.message ?? "",
  };
};
