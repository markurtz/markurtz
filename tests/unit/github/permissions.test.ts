// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A workflow grants nothing at the top (`permissions: {}`), and each job
// names the scopes it needs, so a new job starts with none.
import { describe, expect, test } from "vitest";
import { readWorkflow, type Workflow, workflows } from "../../helpers/workflows";

const isEmpty = (value: unknown): boolean =>
  value !== null && typeof value === "object" && Object.keys(value).length === 0;

/** What a workflow's permissions miss. */
const permissionProblems = (w: Workflow): string[] => [
  ...(isEmpty(w.data["permissions"]) ? [] : [`${w.file}: set permissions: {} at the top`]),
  ...w.jobs
    .filter((j) => j.permissions === undefined)
    .map((j) => `${w.file}:${j.line}: job ${j.id} sets no permissions`),
];

describe("least-privilege permissions", { tags: ["smoke"] }, () => {
  test.each(workflows().map((w) => [w.file, w] as const))("%s", (_, w) => {
    expect(permissionProblems(w)).toEqual([]);
  });
});

describe("permissionProblems", { tags: ["sanity"] }, () => {
  test("an empty top level and a job with its own passes", () => {
    const w = readWorkflow(
      "s.yml",
      `on: push\npermissions: {}\njobs:\n  a:\n    permissions:\n      contents: read\n`,
    );
    expect(permissionProblems(w)).toEqual([]);
  });

  test("a top-level grant, or a job with none, fails", () => {
    const w = readWorkflow("s.yml", `on: push\npermissions:\n  contents: write\njobs:\n  a: {}\n`);
    expect(permissionProblems(w)).toEqual([
      "s.yml: set permissions: {} at the top",
      "s.yml:5: job a sets no permissions",
    ]);
  });
});
