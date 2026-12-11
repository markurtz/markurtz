// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A job checks out before it uses a local action, since `./` reads the
// action from the workspace. A job that calls a reusable workflow needs no checkout.
import { describe, expect, test } from "vitest";
import { type Job, readWorkflow, where, workflows } from "../../helpers/workflows";

const CHECKOUT = /^actions\/checkout@/;

/** The local actions a job uses before any checkout step. */
const beforeCheckout = (job: Job): string[] => {
  const first = job.steps.findIndex((s) => CHECKOUT.test(s.uses ?? ""));
  return job.steps
    .filter((s) => s.uses?.startsWith("./") && (first < 0 || s.index < first))
    .map((s) => `${where(s)}: ${s.uses} comes before any checkout`);
};

describe("checkout before a local action", { tags: ["smoke"] }, () => {
  test("every job checks out before it uses ./ (and $/, which has the same need under act)", () => {
    const problems = workflows().flatMap((w) =>
      w.jobs.flatMap((j) =>
        beforeCheckout({
          ...j,
          steps: j.steps.map((s) => ({ ...s, uses: s.uses?.replace(/^\$\//, "./") })),
        }),
      ),
    );
    expect(problems).toEqual([]);
  });
});

/** A sample job with these steps. */
const job = (steps: string): Job =>
  readWorkflow("sample.yml", `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`)
    .jobs[0] as Job;

describe("beforeCheckout", { tags: ["sanity"] }, () => {
  test("a local action after checkout passes", () => {
    expect(
      beforeCheckout(
        job(`      - uses: actions/checkout@x\n      - uses: ./.github/actions/setup\n`),
      ),
    ).toEqual([]);
  });

  test("a local action before checkout, or with none, fails", () => {
    expect(
      beforeCheckout(
        job(`      - uses: ./.github/actions/setup\n      - uses: actions/checkout@x\n`),
      ),
    ).toEqual(["sample.yml:6: ./.github/actions/setup comes before any checkout"]);
    expect(beforeCheckout(job(`      - uses: ./.github/actions/setup\n`))).toHaveLength(1);
  });
});
