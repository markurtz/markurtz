// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every workflow and job has a name that reads well where GitHub shows it: "Workflow / Job
// (target)". GitHub adds the slash between a workflow and its job, or a calling job and a called
// one, and adds a matrix job's values in parentheses, so a name starts with a capital, holds no
// separator of its own and names no matrix value (a skipped matrix job would show it unfilled).
// A stage gate ends in "gate".
import { describe, expect, test } from "vitest";
import { workflows } from "../../helpers/workflows";

/** What's wrong with one workflow or job name, or nothing. */
const nameProblem = (name: string | undefined): string | undefined => {
  if (!name) return "has no name";
  if (!/^[A-Z0-9]/.test(name)) return `${name}: starts with a capital`;
  if (/[|/]/.test(name)) return `${name}: GitHub adds the separator`;
  if (/\$\{\{/.test(name)) return `${name}: GitHub adds a matrix job's values`;
  return undefined;
};

describe("names", { tags: ["smoke"] }, () => {
  test("every workflow and job has a plain, capitalized name", () => {
    const named: { where: string; name: string | undefined }[] = [];
    for (const w of workflows()) {
      named.push({
        where: w.file,
        name: typeof w.data["name"] === "string" ? w.data["name"] : undefined,
      });
      for (const j of w.jobs) named.push({ where: `${w.file} ${j.id}`, name: j.name });
    }
    const problems = named.flatMap(({ where, name }) => {
      const problem = nameProblem(name);
      return problem ? [`${where}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  test("ci.yml's stage gates are named for their stage", () => {
    const ci = workflows().find((w) => w.file.endsWith("/ci.yml"));
    const gates = ci?.jobs.filter((j) => j.id.startsWith("stage-")).map((j) => j.name);
    expect(gates).toEqual(["Quality gate", "Functional gate", "Build gate", "E2E gate"]);
  });
});

describe("nameProblem", { tags: ["sanity"] }, () => {
  test.each([
    ["Quality", undefined],
    ["E2E gate", undefined],
    [undefined, "has no name"],
    ["quality", "quality: starts with a capital"],
    ["PR | Labels", "PR | Labels: GitHub adds the separator"],
    ["CI / Test", "CI / Test: GitHub adds the separator"],
    ["Test (${{ matrix.block }})", "Test (${{ matrix.block }}): GitHub adds a matrix job's values"],
  ])("%s", (name, problem) => {
    expect(nameProblem(name)).toBe(problem);
  });
});
