// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The failure notice against a fake GitHub API: a failed run opens or comments on the issue, and
// a passing run closes it only when every job it reported ran and passed.
import { describe, expect, test } from "vitest";
import { keepOpenReason, report, reportedJobs } from "../../../scripts/ci-failure.mjs";
import { withEnv } from "@markurtz/testing/env";
import { readIn, tempDir } from "@markurtz/testing/fs";

type Job = { name: string; conclusion: string | null; html_url?: string };
type Issue = {
  number: number;
  title: string;
  body?: string;
  html_url: string;
  pull_request?: object;
};

/** A fake github-script API: what it holds, and every write it saw. */
const fake = ({
  issues = [] as Issue[],
  comments = [] as { body: string }[],
  jobs = [] as Job[],
  event = "push",
  sha = "a".repeat(40),
  head = "a".repeat(40),
  ref = "refs/heads/main",
} = {}) => {
  const branches: string[] = [];
  const writes: [string, Record<string, unknown>][] = [];
  const notices: string[] = [];
  const lists = new Map<unknown, unknown[]>();
  /** The lists asked for, by name. */
  const listed: string[] = [];
  const rest = {
    issues: {
      listForRepo: () => undefined,
      listComments: () => undefined,
      createComment: async (a: Record<string, unknown>) => void writes.push(["comment", a]),
      update: async (a: Record<string, unknown>) => void writes.push(["update", a]),
      create: async (a: Record<string, unknown>) => {
        writes.push(["create", a]);
        return { data: { number: 5, html_url: "https://example.test/5" } };
      },
    },
    actions: { listJobsForWorkflowRun: () => undefined },
    repos: {
      get: async () => ({ data: { default_branch: "main" } }),
      getBranch: async (a: { branch: string }) => {
        branches.push(a.branch);
        return { data: { commit: { sha: head } } };
      },
    },
  };
  lists.set(rest.issues.listForRepo, issues);
  lists.set(rest.issues.listComments, comments);
  lists.set(rest.actions.listJobsForWorkflowRun, jobs);
  const api = {
    github: {
      rest,
      paginate: async (fn: unknown) => {
        listed.push(
          fn === rest.issues.listForRepo
            ? "issues"
            : fn === rest.issues.listComments
              ? "comments"
              : "jobs",
        );
        return lists.get(fn) ?? [];
      },
    },
    context: {
      repo: { owner: "o", repo: "r" },
      workflow: "main",
      serverUrl: "https://github.example",
      runId: 42,
      runNumber: 7,
      eventName: event,
      sha,
      ref,
    },
    core: { notice: (m: string) => void notices.push(m) },
  };
  const out = tempDir();
  withEnv({ GITHUB_STEP_SUMMARY: `${out}/summary.md` });
  return { api, writes, notices, branches, listed, summary: () => readIn(out, "summary.md") };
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
    expect(first.summary()).toContain("Opened [#5](https://example.test/5)");
    const again = fake({ jobs: [], issues: [{ ...ISSUE, pull_request: {} }, ISSUE] });
    await report(again.api, { status: "failure" });
    expect(again.writes).toEqual([["comment", expect.objectContaining({ issue_number: 3 })]]);
    expect(again.writes[0]?.[1]["body"]).toContain("- See the run for details.");
  });

  test("a passing run closes the issue when every reported job passed", async () => {
    const f = fake({ issues: [ISSUE], jobs: [{ name: "CI / Test (web)", conclusion: "success" }] });
    await report(f.api, { status: "success" });
    expect(f.writes.map(([kind]) => kind)).toEqual(["comment", "update"]);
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
    expect(release.branches).toEqual(["release/0.4"]);
    expect(release.writes.map(([kind]) => kind)).toEqual(["comment", "update"]);
    // A tag's push has no branch: main's tip.
    const tag = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      ref: "refs/tags/v1",
    });
    await report(tag.api, { status: "success" });
    expect(tag.branches).toEqual(["main"]);
    const schedule = fake({
      issues: [ISSUE],
      jobs: [{ name: "CI / Test (web)", conclusion: "success" }],
      event: "schedule",
      head: "b".repeat(40),
    });
    await report(schedule.api, { status: "success" });
    expect(schedule.writes.map(([kind]) => kind)).toEqual(["comment", "update"]);
    const none = fake();
    await report(none.api, { status: "success" });
    expect(none.summary()).toContain("No open `ci-failure` issue for this workflow.");
    // A passing run with no issue to close reads the open issues and nothing else.
    expect(none.listed).toEqual(["issues"]);
    expect(schedule.listed).toEqual(["issues", "jobs", "comments"]);
  });

  test("without a summary file it writes nothing there", async () => {
    const f = fake();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    await expect(report(f.api, { status: "skipped" })).resolves.toBeUndefined();
  });
});
