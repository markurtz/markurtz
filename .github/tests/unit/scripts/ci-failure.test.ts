// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The failure notice against a fake GitHub API: a failed run opens or comments on the issue, and
// a passing run closes it only when every job it reported ran and passed.
import { describe, expect, test } from "vitest";
import { keepOpenReason, report, reportedJobs } from "../../../scripts/ci-failure.mjs";
import { withEnv } from "@markurtz/testing/env";
import { fakeScript } from "../../helpers/github-script";

type Job = { name: string; conclusion: string | null; html_url?: string };
type Issue = {
  number: number;
  title: string;
  body?: string;
  html_url: string;
  pull_request?: object;
};

/** The shared fake, holding these issues, comments and jobs. */
const fake = ({
  issues = [] as Issue[],
  comments = [] as { body: string }[],
  jobs = [] as Job[],
  event = "push",
  sha = "a".repeat(40),
  head = "a".repeat(40),
  ref = "refs/heads/main",
} = {}) => {
  const script = fakeScript({
    lists: {
      "issues.listForRepo": issues,
      "issues.listComments": comments,
      "actions.listJobsForWorkflowRun": jobs,
    },
    eventName: event,
    sha,
    head,
    ref,
  });
  return {
    ...script,
    /** The branches whose tip was asked for. */
    branches: () =>
      script.reads.filter(([name]) => name === "repos.getBranch").map(([, args]) => args["branch"]),
    /** The listings asked for, in order. */
    listed: () => script.reads.map(([name]) => name).filter((name) => /\.list[A-Z]/.test(name)),
  };
};

const ISSUE: Issue = {
  number: 3,
  title: "ci-failure: main",
  body: "[main run 6](u) failed.\n\n- [CI / Test (web)](u): failure",
  html_url: "https://example.test/3",
};

describe("reportedJobs and keepOpenReason", { tags: ["sanity"] }, () => {
  test("reads the failed jobs from the body and comments", () => {
    expect([
      ...reportedJobs([
        ISSUE.body,
        "- [Deploy / Pages](u): cancelled\n- [x](u): success",
        undefined,
      ]),
    ]).toEqual(["CI / Test (web)", "Deploy / Pages"]);
  });

  test("keeps the issue open while a reported job didn't run and pass", () => {
    const reported = new Set(["a", "b"]);
    expect(
      keepOpenReason(reported, [
        { name: "a", conclusion: "success" },
        { name: "b", conclusion: "success" },
      ]),
    ).toBe("");
    expect(
      keepOpenReason(reported, [
        { name: "a", conclusion: "success" },
        { name: "b", conclusion: "skipped" },
      ]),
    ).toBe("these jobs didn't run and pass in this run: b");
  });
});

describe("report", { tags: ["sanity"] }, () => {
  test("a skipped run changes nothing", async () => {
    const f = fake({ issues: [ISSUE] });
    await report(f.api, { status: "skipped" });
    expect(f.writes).toEqual([]);
    expect(f.summary()).toContain("Run skipped updating any `ci-failure` issue.");
  });

  test("a failed run opens the issue with its failed jobs, then comments on it", async () => {
    const jobs = [
      { name: "CI / Test (web)", conclusion: "failure", html_url: "u1" },
      { name: "CI / Quality (repo)", conclusion: "success", html_url: "u2" },
    ];
    const first = fake({ jobs });
    await report(first.api, { status: "failure", key: " nightly " });
    expect(first.writes[0]?.[1]).toMatchObject({
      title: "ci-failure: main (nightly)",
      labels: ["ci-failure"],
    });
    expect(first.writes[0]?.[1]["body"]).toContain("- [CI / Test (web)](u1): failure");
    expect(first.summary()).toContain("Opened [#9](https://example.test/9)");
    const again = fake({ jobs: [], issues: [{ ...ISSUE, pull_request: {} }, ISSUE] });
    await report(again.api, { status: "failure" });
    expect(again.writes).toEqual([
      ["issues.createComment", expect.objectContaining({ issue_number: 3 })],
    ]);
    expect(again.writes[0]?.[1]["body"]).toContain("- See the run for details.");
  });

  test("a passing run closes the issue when every reported job passed", async () => {
    const f = fake({ issues: [ISSUE], jobs: [{ name: "CI / Test (web)", conclusion: "success" }] });
    await report(f.api, { status: "success" });
    expect(f.writes.map(([kind]) => kind)).toEqual(["issues.createComment", "issues.update"]);
    expect(f.summary()).toContain("Closed [#3]");
  });

  test("a run that skipped a reported job keeps the issue open", async () => {
    const f = fake({
      issues: [ISSUE],
      comments: [{ body: "- [Deploy / Pages](u): failure" }],
      jobs: [
        { name: "CI / Test (web)", conclusion: "success" },
        { name: "Deploy / Pages", conclusion: "skipped" },
      ],
    });
    await report(f.api, { status: "success" });
    expect(f.writes).toEqual([]);
    expect(f.notices).toEqual([
      "Kept #3 open: these jobs didn't run and pass in this run: Deploy / Pages.",
    ]);
  });

  test("allow-close off, or a push behind main, keeps it open; no issue is a no-op", async () => {
    const off = fake({ issues: [ISSUE] });
    await report(off.api, { status: "success", allowClose: false });
    expect(off.notices[0]).toBe("Kept #3 open: one or more jobs in this run were skipped.");
    const behind = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      head: "b".repeat(40),
    });
    await report(behind.api, { status: "success" });
    expect(behind.notices[0]).toBe("Kept #3 open: aaaaaaa is behind main at bbbbbbb.");
    // A release branch's push is checked against its own tip, and closes the issue there.
    const release = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      ref: "refs/heads/release/0.4",
    });
    await report(release.api, { status: "success" });
    expect(release.branches()).toEqual(["release/0.4"]);
    expect(release.writes.map(([kind]) => kind)).toEqual(["issues.createComment", "issues.update"]);
    // A tag's push has no branch: main's tip.
    const tag = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      ref: "refs/tags/v1",
    });
    await report(tag.api, { status: "success" });
    expect(tag.branches()).toEqual(["main"]);
    const schedule = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      event: "schedule",
      head: "b".repeat(40),
    });
    await report(schedule.api, { status: "success" });
    expect(schedule.writes.map(([kind]) => kind)).toEqual([
      "issues.createComment",
      "issues.update",
    ]);
    const none = fake();
    await report(none.api, { status: "success" });
    expect(none.summary()).toContain("No open `ci-failure` issue for this workflow.");
    // A passing run with no issue to close reads the open issues and nothing else.
    expect(none.listed()).toEqual(["issues.listForRepo"]);
    expect(schedule.listed()).toEqual([
      "issues.listForRepo",
      "actions.listJobsForWorkflowRun",
      "issues.listComments",
    ]);
  });

  test("without a summary file it writes nothing there", async () => {
    const f = fake();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    await expect(report(f.api, { status: "skipped" })).resolves.toBeUndefined();
  });
});
