// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The PR pr-report.yml trusts behind a finished pr.yml run, from the API: the open PR whose head
// is the run's commit on the run's repository.
import { describe, expect, test } from "vitest";
import { lookUp } from "../../../scripts/pr-info.mjs";
import { fakeScript } from "../../helpers/github-script";

const SHA = "b".repeat(40);
/** An open PR, as the API lists it. */
const pr = (over: Record<string, unknown> = {}) => ({
  number: 4,
  head: { sha: SHA, repo: { full_name: "o/r" } },
  ...over,
});
const RUN = { headSha: SHA, headRepo: "o/r", headBranch: "fix/a" };

describe("lookUp", { tags: ["sanity"] }, () => {
  test("sets the matched PR's number, reading only the head branch's open PRs", async () => {
    const fake = fakeScript({ lists: { "pulls.list": [pr()] } });
    await lookUp(fake.api, RUN);
    expect(fake.outputs).toEqual({ number: "4" });
    expect(fake.reads).toEqual([
      ["pulls.list", { owner: "o", repo: "r", state: "open", head: "o:fix/a", per_page: 100 }],
    ]);
  });

  test("with no open PR on that commit, the number is empty, with a notice", async () => {
    const fake = fakeScript({
      lists: { "pulls.list": [pr({ head: { sha: "c".repeat(40), repo: { full_name: "o/r" } } })] },
    });
    expect(await lookUp(fake.api, RUN)).toEqual({ number: "" });
    expect(fake.outputs).toEqual({ number: "" });
    expect(fake.notices).toEqual([`No open PR has head ${SHA}; it was closed or has moved on`]);
  });

  test("a PR matches on both its head commit and its head repository", async () => {
    const fork = pr({ number: 5, head: { sha: SHA, repo: { full_name: "x/r" } } });
    const both = fakeScript({ lists: { "pulls.list": [fork, pr()] } });
    expect(await lookUp(both.api, RUN)).toEqual({ number: "4" });
    // A fork's PR on the same commit, or one whose repository is gone, is not this run's.
    const gone = pr({ head: { sha: SHA, repo: null } });
    const other = fakeScript({ lists: { "pulls.list": [fork, gone] } });
    expect(await lookUp(other.api, RUN)).toEqual({ number: "" });
  });
});
