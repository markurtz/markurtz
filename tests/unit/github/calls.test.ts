// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A job that calls a reusable workflow grants every permission that workflow's jobs ask for,
// skipped ones included: GitHub checks this when it loads the run, and refuses to start a run
// where a called job asks for more than its caller grants. It also refuses a value that isn't a
// boolean or a number for a called workflow's input of that type, and on push or schedule a bare
// `${{ inputs.x }}` is empty.
import { describe, expect, test } from "vitest";
import { type Job, readWorkflow, type Workflow, where, workflows } from "../../helpers/workflows";

const LEVEL: Record<string, number> = { none: 0, read: 1, write: 2 };
/** A bare reference, such as `${{ inputs.dry_run }}`, which can be empty. */
const BARE = /^\$\{\{\s*[\w.-]+\s*\}\}$/;
/** The input types GitHub refuses a string for. */
const TYPED = new Set(["boolean", "number"]);

/** The boolean and number inputs a calling job passes as a bare reference. */
export const typeProblems = (job: Job, called: Workflow): string[] => {
  const call = called.on["workflow_call"] as { inputs?: Record<string, { type?: string }> } | null;
  const inputs = call?.inputs ?? {};
  return Object.entries(job.with)
    .filter(([name, value]) => TYPED.has(inputs[name]?.type ?? "") && BARE.test(String(value)))
    .map(
      ([name, value]) =>
        `${where(job)}: ${name} is a ${inputs[name]?.type}, and ${String(value)} can be empty`,
    );
};

/** Every scope a workflow's jobs ask for, at the highest level any asks. */
const asks = (w: Workflow): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const job of w.jobs)
    for (const [scope, level] of Object.entries((job.permissions ?? {}) as Record<string, string>))
      if ((LEVEL[level] ?? 0) > (LEVEL[out[scope] ?? "none"] ?? 0)) out[scope] = level;
  return out;
};

/** The scopes a calling job grants too little of. */
export const grantProblems = (job: Job, called: Workflow): string[] => {
  const grants = (job.permissions ?? {}) as Record<string, string>;
  return Object.entries(asks(called))
    .filter(([scope, level]) => (LEVEL[grants[scope] ?? "none"] ?? 0) < (LEVEL[level] ?? 0))
    .map(([scope, level]) => `${where(job)}: ${called.file} asks for ${scope}: ${level}`);
};

describe("calls to reusable workflows", { tags: ["smoke"] }, () => {
  const all = workflows();
  const byFile = new Map(all.map((w) => [w.file, w]));
  test.each(all.map((w) => [w.file, w] as const))("%s grants what its calls ask for", (_, w) => {
    expect(
      w.jobs
        .filter((job) => job.uses?.startsWith("./"))
        .flatMap((job) => grantProblems(job, byFile.get(job.uses!.slice(2)) as Workflow)),
    ).toEqual([]);
  });
});

describe("typed inputs to reusable workflows", { tags: ["smoke"] }, () => {
  const all = workflows();
  const byFile = new Map(all.map((w) => [w.file, w]));
  test.each(all.map((w) => [w.file, w] as const))("%s passes a real value to each", (_, w) => {
    expect(
      w.jobs
        .filter((job) => job.uses?.startsWith("./"))
        .flatMap((job) => typeProblems(job, byFile.get(job.uses!.slice(2)) as Workflow)),
    ).toEqual([]);
  });
});

describe("typeProblems", { tags: ["sanity"] }, () => {
  test("names a bare reference to a boolean or number input, and accepts expressions and strings", () => {
    const called = readWorkflow(
      ".github/workflows/c.yml",
      "on:\n  workflow_call:\n    inputs:\n      dry: { type: boolean }\n      n: { type: number }\n      s: { type: string }\njobs: {}\n",
    );
    const caller = readWorkflow(
      "s.yml",
      "on: push\njobs:\n  x:\n    uses: ./.github/workflows/c.yml\n    with:\n      dry: ${{ inputs.dry }}\n      n: ${{ inputs.n }}\n      s: ${{ inputs.s }}\n",
    );
    expect(typeProblems(caller.jobs[0] as Job, called)).toEqual([
      "s.yml:4: dry is a boolean, and ${{ inputs.dry }} can be empty",
      "s.yml:4: n is a number, and ${{ inputs.n }} can be empty",
    ]);
    const fixed = readWorkflow(
      "s.yml",
      "on: push\njobs:\n  x:\n    uses: ./.github/workflows/c.yml\n    with:\n      dry: ${{ inputs.dry == true }}\n      n: 3\n",
    );
    expect(typeProblems(fixed.jobs[0] as Job, called)).toEqual([]);
  });
});

describe("grantProblems", { tags: ["sanity"] }, () => {
  test("names each scope granted too little, and accepts more than asked", () => {
    const called = readWorkflow(
      ".github/workflows/c.yml",
      "on: workflow_call\njobs:\n  a:\n    permissions:\n      contents: read\n      issues: write\n  b:\n    permissions:\n      contents: write\n",
    );
    const caller = readWorkflow(
      "s.yml",
      "on: push\njobs:\n  x:\n    uses: ./.github/workflows/c.yml\n    permissions:\n      contents: read\n      pages: write\n",
    );
    expect(grantProblems(caller.jobs[0] as Job, called)).toEqual([
      "s.yml:4: .github/workflows/c.yml asks for contents: write",
      "s.yml:4: .github/workflows/c.yml asks for issues: write",
    ]);
  });
});
