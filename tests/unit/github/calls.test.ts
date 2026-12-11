// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A job that calls a reusable workflow grants every permission that workflow's jobs ask for,
// skipped ones included: GitHub checks this when it loads the run, and refuses to start a run
// where a called job asks for more than its caller grants.
import { describe, expect, test } from "vitest";
import { type Job, readWorkflow, type Workflow, where, workflows } from "../../helpers/workflows";

const LEVEL: Record<string, number> = { none: 0, read: 1, write: 2 };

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
