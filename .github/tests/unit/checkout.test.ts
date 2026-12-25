// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A job checks out before it uses a local action, since `./` reads the
// action from the workspace. A job that calls a reusable workflow needs no checkout. A job that
// asks the deploy script what is live checks out the whole history, with its tags and main.
import { describe, expect, test } from "vitest";
import { type Job, readWorkflow, where, workflows } from "../helpers/workflows";

const CHECKOUT = /^actions\/checkout@/;

/** The local actions a job uses before any checkout step. */
const beforeCheckout = (job: Job): string[] => {
  const first = job.steps.findIndex((s) => CHECKOUT.test(s.uses ?? ""));
  return job.steps
    .filter((s) => s.uses?.startsWith("./") && (first < 0 || s.index < first))
    .map((s) => `${where(s)}: ${s.uses} comes before any checkout`);
};

describe("checkout before a local action", { tags: ["smoke"] }, () => {
  test("every job checks out before it uses ./", () => {
    expect(workflows().flatMap((w) => w.jobs.flatMap(beforeCheckout))).toEqual([]);
  });
});

describe("a job that only runs the workflow scripts", { tags: ["smoke"] }, () => {
  test("the pull request rules job checks out the scripts and nothing else", () => {
    const rules = workflows()
      .find((w) => w.file.endsWith("/pr-hygiene.yml"))
      ?.jobs.flatMap((j) => j.steps)
      .filter((s) => CHECKOUT.test(s.uses ?? ""));
    expect(rules?.length).toBeGreaterThan(0);
    expect(rules?.filter((s) => s.with["sparse-checkout"] !== ".github/scripts")).toEqual([]);
  });
});

const READS_HISTORY = /deploy\.mjs (root|changed|try)\b/;

/** The jobs that ask the deploy script about history from a checkout that has none. */
const shallow = (job: Job): string[] =>
  job.steps.some((s) => READS_HISTORY.test(s.run ?? "")) &&
  !job.steps.some((s) => CHECKOUT.test(s.uses ?? "") && s.with["fetch-depth"] === 0)
    ? [`${job.id}: deploy.mjs reads tags and main, so its checkout needs fetch-depth: 0`]
    : [];

describe("the deploy script's checkout", { tags: ["smoke"] }, () => {
  test("every job that asks it what is live has the whole history", () => {
    const jobs = workflows().flatMap((w) => w.jobs);
    expect(jobs.filter((j) => j.steps.some((s) => READS_HISTORY.test(s.run ?? "")))).toHaveLength(
      3,
    );
    expect(jobs.flatMap(shallow)).toEqual([]);
  });

  test("a shallow checkout is named", () => {
    const run = "      - run: node .github/scripts/deploy.mjs changed\n";
    expect(shallow(job(`      - uses: actions/checkout@x\n${run}`))).toHaveLength(1);
    expect(
      shallow(
        job(`      - uses: actions/checkout@x\n        with:\n          fetch-depth: 0\n${run}`),
      ),
    ).toEqual([]);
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
