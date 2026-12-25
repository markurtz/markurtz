// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every `mise run <task>` a workflow or action runs is a task `mise tasks ls`
// knows, and every flag it passes is one the task declares. Workflows only call mise verbs, so a
// renamed task or flag would otherwise first fail on GitHub.
import { execFileSync } from "node:child_process";
import { describe, expect, test } from "vitest";
import { allSteps, where } from "../helpers/workflows";

/** One task, as `mise tasks ls --json` gives it. */
interface Task {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly usage: string;
}

/** mise's own flags, which come before the task name or apply to any task. */
const MISE_FLAGS = new Set(["--quiet", "-q", "--silent", "-s", "--yes", "-y"]);

/** The flags written out in a text: `--name` or `-n`, each a word of its own. */
const flagsIn = (text: string): string[] =>
  [...text.matchAll(/(?:^|\s)(--?[\w-]+)(?=\s|$)/g)].map((f) => f[1] ?? "");

/**
 * Each `mise run` in a shell text: the task and the flags given to it, those of an array it
 * expands (`args=(--unit)`, `args+=(--cov)`, then `"\${args[@]}"`) among them.
 */
const runsOf = (script: string): { task: string; flags: string[] }[] => {
  // A command carried over lines with a trailing backslash is one command.
  const code = script.replaceAll(/\\\n\s*/g, " ");
  return [...code.matchAll(/\bmise run((?:\s+-{1,2}[\w-]+)*)\s+([\w:/-]+)([^\n;&|)]*)/g)].map(
    (m) => {
      const given = (m[3] ?? "").split(/\s--\s/)[0] ?? "";
      const arrays = [...given.matchAll(/\$\{(\w+)\[@\]\}/g)].flatMap((a) =>
        [...code.matchAll(new RegExp(String.raw`\b${a[1]}\+?=\(([^)]*)\)`, "g"))].map(
          (filled) => filled[1] ?? "",
        ),
      );
      return {
        task: m[2] ?? "",
        flags: [...flagsIn(given), ...arrays.flatMap(flagsIn)].filter((f) => !MISE_FLAGS.has(f)),
      };
    },
  );
};

/** What's wrong with one `mise run`, or nothing. */
const runProblem = (
  run: { task: string; flags: string[] },
  tasks: readonly Task[],
): string | undefined => {
  // A root task's full name is //:<name>; a project's is //<folder>:<name>, typed in full.
  const task = tasks.find(
    (t) => [run.task, `//:${run.task}`].includes(t.name) || t.aliases.includes(run.task),
  );
  if (!task) return `mise run ${run.task}: no such task`;
  const unknown = run.flags.filter(
    (f) => !new RegExp(`flag "(?:-\\w )?${f}[ ="]`).test(task.usage),
  );
  return unknown.length > 0 ? `mise run ${run.task}: no flag ${unknown.join(", ")}` : undefined;
};

describe("workflows run tasks that exist", { tags: ["smoke"] }, () => {
  test("every mise run names a task and its flags", () => {
    const tasks = JSON.parse(
      execFileSync("mise", ["tasks", "ls", "--json", "--all", "--hidden"], { encoding: "utf8" }),
    ) as Task[];
    expect(tasks.length).toBeGreaterThan(20);
    const runs = allSteps().flatMap((s) => runsOf(s.run ?? "").map((r) => [s, r] as const));
    expect(runs.length).toBeGreaterThan(10);
    const problems = allSteps().flatMap((s) =>
      runsOf(s.run ?? "").flatMap((r) => {
        const problem = runProblem(r, tasks);
        return problem ? [`${where(s)}: ${problem}`] : [];
      }),
    );
    expect(problems).toEqual([]);
  });
});

describe("runsOf and runProblem", { tags: ["sanity"] }, () => {
  const tasks: Task[] = [
    { name: "//:build", aliases: [], usage: 'flag "--target <target>"\nflag "--block <name>"\n' },
    { name: "//infra:plan", aliases: [], usage: 'flag "--drift"\n' },
  ];

  test("reads the task and its flags, leaving out mise's own and what follows --", () => {
    expect(
      runsOf('mise run --quiet build --target dev -- --x\nmise run lint --block "$b"'),
    ).toEqual([
      { task: "build", flags: ["--target"] },
      { task: "lint", flags: ["--block"] },
    ]);
  });

  test("the flags of an array the command expands are read", () => {
    const code =
      'args=(--unit --int --block "$BLOCK" "--$LEVEL")\nif x; then args+=(--cov); fi\nmise run test "${args[@]}"';
    expect(runsOf(code)).toEqual([
      { task: "test", flags: ["--unit", "--int", "--block", "--cov"] },
    ]);
  });

  test("a command carried over lines keeps its later flags", () => {
    expect(runsOf("mise run test --unit \\\n  --block web \\\n  --nope\nmise run lint")).toEqual([
      { task: "test", flags: ["--unit", "--block", "--nope"] },
      { task: "lint", flags: [] },
    ]);
  });

  test.each([
    [{ task: "build", flags: ["--target"] }, undefined],
    [{ task: "//infra:plan", flags: ["--drift"] }, undefined],
    [{ task: "nosuch", flags: [] }, "mise run nosuch: no such task"],
    [{ task: "build", flags: ["--nope"] }, "mise run build: no flag --nope"],
  ])("%o", (run, problem) => {
    expect(runProblem(run, tasks)).toBe(problem);
  });
});
