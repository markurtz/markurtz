// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every call to a reusable workflow or a local action passes the inputs it
// requires and none it doesn't declare. A typo in `with:` is otherwise silently dropped.
import { describe, expect, test } from "vitest";
import {
  actions,
  allSteps,
  type Data,
  inputsOf,
  isRequired,
  jobSteps,
  localPath,
  readAction,
  readWorkflow,
  where,
  workflows,
} from "../helpers/workflows";

/** The problems with one call's `with:`, given the inputs the callee declares. */
const callProblems = (at: string, callee: string, given: Data, declared: Data): string[] => [
  ...Object.keys(declared)
    .filter((name) => isRequired(declared[name]) && !(name in given))
    .map((name) => `${at}: ${callee} needs input ${name}`),
  ...Object.keys(given)
    .filter((name) => !(name in declared))
    .map((name) => `${at}: ${callee} has no input ${name}`),
];

describe("inputs of local workflows and actions", { tags: ["smoke"] }, () => {
  test("every call passes the required inputs and only declared ones", () => {
    const callable = new Map(workflows().map((w) => [w.file, inputsOf(w, "workflow_call")]));
    const steps = new Map(actions().map((a) => [a.dir, a.inputs]));
    const calls = workflows().flatMap((w) =>
      w.jobs.filter((j) => callable.has(localPath(j.uses) ?? "")),
    );
    const uses = allSteps().filter((s) => steps.has(localPath(s.uses) ?? ""));
    expect(calls.length).toBeGreaterThan(0);
    expect(uses.length).toBeGreaterThan(0);
    const problems = [
      ...calls.map((j) => [j, callable] as const),
      ...uses.map((s) => [s, steps] as const),
    ].flatMap(([at, declared]) => {
      const path = localPath(at.uses) ?? "";
      return callProblems(where(at), path, at.with, declared.get(path) ?? {});
    });
    expect(problems).toEqual([]);
  });

  test("every local reference names a workflow or action this test can read", () => {
    const known = new Set([...workflows().map((w) => w.file), ...actions().map((a) => a.dir)]);
    const unknown = [
      ...workflows().flatMap((w) => w.jobs.map((j) => j.uses)),
      ...jobSteps().map((s) => s.uses),
      ...actions().flatMap((a) => a.steps.map((s) => s.uses)),
    ]
      .map(localPath)
      .filter((p): p is string => p !== undefined && !known.has(p));
    expect(unknown).toEqual([]);
  });
});

describe("callProblems", { tags: ["sanity"] }, () => {
  const callee = readWorkflow(
    "callee.yml",
    `on:\n  workflow_call:\n    inputs:\n      level: { type: string, required: true }\n      full: { type: boolean, required: true, default: false }\n      cache: { type: string }\njobs: {}\n`,
  );
  const declared = inputsOf(callee, "workflow_call");

  test("a call with the required input passes", () => {
    expect(callProblems("a", "callee.yml", { level: "sanity" }, declared)).toEqual([]);
  });

  test("a missing required input and an undeclared one fail; a defaulted one may be left out", () => {
    expect(callProblems("a", "callee.yml", { lvl: "sanity" }, declared)).toEqual([
      "a: callee.yml needs input level",
      "a: callee.yml has no input lvl",
    ]);
  });

  test("an action's inputs are read the same way", () => {
    const action = readAction(
      "x/action.yml",
      `name: x\ninputs:\n  token:\n    required: true\nruns:\n  using: composite\n  steps: []\n`,
    );
    expect(callProblems("b", "x", {}, action.inputs)).toEqual(["b: x needs input token"]);
  });
});
