// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Workflows stay thin. A `run:` step, or an inline github-script,
// is at most ten lines of glue (blank lines and comments aside) around one `mise run` task or one
// script in .github/scripts/, where its logic gets unit tests. Logic in YAML can only be tested by
// running the workflow.
import { describe, expect, test } from "vitest";
import {
  allSteps,
  codeLines,
  codeOf,
  readWorkflow,
  type Step,
  where,
} from "../../helpers/workflows";

/** The most lines of code an inline block may have. */
const MAX_LINES = 10;

/** A step whose inline code is too long, or nothing. */
const thinProblem = (step: Step): string | undefined => {
  const code = codeOf(step);
  if (code === undefined) return undefined;
  const n = codeLines(code);
  return n > MAX_LINES
    ? `${where(step)}: ${n} lines inline; move them into .github/scripts/ (at most ${MAX_LINES})`
    : undefined;
};

describe("thin workflows", { tags: ["smoke"] }, () => {
  test("no inline block is over ten lines", () => {
    const problems = allSteps()
      .map(thinProblem)
      .filter((p): p is string => p !== undefined);
    expect(problems).toEqual([]);
  });
});

/** A sample step. */
const step = (body: string): Step =>
  readWorkflow("s.yml", `on: push\njobs:\n  a:\n    steps:\n${body}`).jobs[0]?.steps[0] as Step;
/** n lines of shell in a block scalar. */
const lines = (n: number): string =>
  Array.from({ length: n }, (_, i) => `          echo ${i}\n`).join("");

describe("thinProblem", { tags: ["sanity"] }, () => {
  test("ten lines pass, with comments and blank lines not counted", () => {
    expect(thinProblem(step(`      - run: |\n          # why\n\n${lines(10)}`))).toBeUndefined();
  });

  test("eleven lines of shell, or of github-script, fail", () => {
    expect(thinProblem(step(`      - name: Long\n        run: |\n${lines(11)}`))).toBe(
      "s.yml:5 (Long): 11 lines inline; move them into .github/scripts/ (at most 10)",
    );
    expect(
      thinProblem(
        step(
          `      - uses: actions/github-script@x\n        with:\n          script: |\n${lines(11).replace(/^ {10}/gm, "            ")}`,
        ),
      ),
    ).toContain("11 lines inline");
  });

  test("a step with no inline code passes", () => {
    expect(thinProblem(step(`      - uses: actions/checkout@x\n`))).toBeUndefined();
  });
});
