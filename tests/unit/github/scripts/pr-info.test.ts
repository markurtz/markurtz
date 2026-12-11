// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The facts pr-report.yml trusts about a finished pr.yml run, all from the API: the open PR whose
// head is the run's commit on the run's repository, and whether the run built the site.
import { describe, expect, test } from "vitest";
import { factsOf, isBot, lookUp, matchPr, NO_PR } from "../../../../.github/scripts/pr-info.mjs";
import { fakeScript } from "../../../helpers/github-script";

const SHA = "b".repeat(40);
/** An open PR, as the API lists it. */
const pr = (over: Record<string, unknown> = {}) => ({
  number: 4,
  head: { sha: SHA, repo: { full_name: "o/r" } },
  user: { type: "User", login: "someone" },
  labels: [],
  ...over,
});
const RUN = { runId: 42, headSha: SHA, headRepo: "o/r" };

describe("pr-info helpers", { tags: ["sanity"] }, () => {
  test("a PR matches on both its head commit and its head repository", () => {
    const fork = pr({ number: 5, head: { sha: SHA, repo: { full_name: "x/r" } } });
    expect(matchPr([fork, pr()], SHA, "o/r")?.number).toBe(4);
    expect(matchPr([fork], SHA, "o/r")).toBeUndefined();
    expect(matchPr([pr({ head: { sha: SHA, repo: null } })], SHA, "o/r")).toBeUndefined();
  });

  test("a bot is the Bot type or a [bot] login", () => {
    expect(isBot({ type: "Bot", login: "x" })).toBe(true);
    expect(isBot({ type: "User", login: "renovate[bot]" })).toBe(true);
    expect(isBot({ type: "User", login: "someone" })).toBe(false);
  });

  test("the facts are strings; an expired site artifact doesn't count", () => {
    const where = { repo: "o/r", headRepo: "o/r" };
    expect(
      factsOf(pr({ labels: [{ name: "preview" }] }), [{ name: "site", expired: false }], where),
    ).toEqual({
      number: "4",
      "same-repo": "true",
      "has-site": "true",
      "author-is-bot": "false",
      "has-preview-label": "true",
    });
    const fork = factsOf(pr({ labels: undefined }), [{ name: "site", expired: true }], {
      ...where,
      headRepo: "x/r",
    });
    expect([fork["same-repo"], fork["has-site"], fork["has-preview-label"]]).toEqual([
      "false",
      "false",
      "false",
    ]);
  });
});

describe("lookUp", { tags: ["sanity"] }, () => {
  test("sets every output from the matched PR and the run's artifacts", async () => {
    const fake = fakeScript({
      lists: {
        "pulls.list": [pr()],
        "actions.listWorkflowRunArtifacts": [{ name: "site", expired: false }],
      },
    });
    await lookUp(fake.api, RUN);
    expect(fake.outputs).toEqual({
      ...NO_PR,
      number: "4",
      "same-repo": "true",
      "has-site": "true",
    });
    expect(fake.reads).toEqual([
      ["pulls.list", { owner: "o", repo: "r", state: "open", per_page: 100 }],
      ["actions.listWorkflowRunArtifacts", { owner: "o", repo: "r", run_id: 42, per_page: 100 }],
    ]);
  });

  test("with no open PR on that commit, every output is empty or false, with a notice", async () => {
    const fake = fakeScript({
      lists: { "pulls.list": [pr({ head: { sha: "c".repeat(40), repo: { full_name: "o/r" } } })] },
    });
    expect(await lookUp(fake.api, RUN)).toEqual(NO_PR);
    expect(fake.outputs).toEqual(NO_PR);
    expect(fake.notices).toEqual([`No open PR has head ${SHA}; it was closed or has moved on`]);
  });
});
