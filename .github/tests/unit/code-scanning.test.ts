// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Code scanning compares a pull request's results with main's, one configuration (workflow, job
// and category) at a time. A configuration that only main uploads is missing on every pull
// request, so each one's check warns "1 configuration not found" and can't say which alerts it
// adds. So every job that uploads results also runs on pull requests.
import { describe, expect, test } from "vitest";
import { reachable, where, workflows, type Job, type Workflow } from "../helpers/workflows";

/** A step that sends results to code scanning: CodeQL's analysis or a SARIF upload. */
const UPLOADS = /^github\/codeql-action\/(analyze|upload-sarif)@/;

/** Workflows a pull request runs: those it triggers, and the reusable ones they call. */
const onPullRequests = (all: readonly Workflow[]): Set<string> =>
  reachable(
    all,
    all.filter((w) => "pull_request" in w.on).map((w) => w.file),
    "calls",
  );

/** A job whose condition leaves pull requests out. */
const skipsPullRequests = (job: Job): boolean =>
  /github\.event_name\s*!=\s*'pull_request'/.test(job.if ?? "");

describe("code scanning uploads", { tags: ["smoke"] }, () => {
  test("every job that uploads results also runs on pull requests", () => {
    const all = workflows();
    const prs = onPullRequests(all);
    const uploading = all.flatMap((w) =>
      w.jobs.filter((job) => job.steps.some((step) => UPLOADS.test(step.uses ?? ""))),
    );
    expect(uploading.length).toBeGreaterThan(0);
    expect(
      uploading.filter((job) => !prs.has(job.file) || skipsPullRequests(job)).map(where),
    ).toEqual([]);
  });

  test("a pull request into a release branch is scanned as one into main is", () => {
    const narrowed = workflows()
      .filter((w) => w.jobs.some((job) => job.steps.some((s) => UPLOADS.test(s.uses ?? ""))))
      .map((w) => ({
        file: w.file,
        branches: (w.on["pull_request"] as { branches?: string[] } | null)?.branches,
      }))
      .filter((w) => w.branches && !w.branches.includes("release/*"));
    expect(narrowed).toEqual([]);
  });
});
