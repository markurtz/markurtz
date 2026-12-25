// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The failure notice the ci-failure action runs through actions/github-script: one open
 * `ci-failure` issue per workflow (and key). A failed run opens it, or comments on it with the
 * failed jobs. A later run closes it only when every job the issue reported failing ran in that
 * run and passed, so a run that skips a job never closes that job's failure.
 *
 * @module
 */

import { appendFileSync } from "node:fs";

/** Conclusions that count as a failed job. */
const FAILED = new Set(["failure", "cancelled", "timed_out"]);
/** A failed job's line in an issue body or comment: `- [name](url): conclusion`. */
const REPORTED = /^- \[(.+)\]\([^)]*\): (?:failure|cancelled|timed_out)$/gm;

/**
 * An issue or a comment on one, as far as these scripts read GitHub's answer.
 *
 * @typedef {{ number: number, title: string, body?: string | null, html_url: string, pull_request?: object }} Issue
 * @typedef {{ body?: string | null }} Comment
 * @typedef {{ name: string, conclusion: string | null, html_url: string }} Job
 */

/**
 * Adds lines to the job's summary, under the notice's heading.
 *
 * @param {string[]} lines
 */
const summary = (lines) => {
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${["### CI Failure Notice", "", ...lines].join("\n")}\n`,
      "utf8",
    );
};

/**
 * The job names an issue's body and comments reported failing.
 *
 * @param {(string | null | undefined)[]} texts
 */
export const reportedJobs = (texts) =>
  new Set(
    texts.flatMap((text) =>
      [...(text ?? "").matchAll(REPORTED)].map((m) => /** @type {string} */ (m[1])),
    ),
  );

/**
 * Why the issue stays open after a run that didn't fail, or "" when it may close: every reported
 * job must have run in this run and passed.
 *
 * @param {Set<string>} reported The jobs the issue reported failing.
 * @param {{ name: string, conclusion: string | null }[]} jobs This run's jobs.
 */
export const keepOpenReason = (reported, jobs) => {
  const passed = new Set(jobs.filter((job) => job.conclusion === "success").map((job) => job.name));
  const missing = [...reported].filter((name) => !passed.has(name));
  return missing.length ? `these jobs didn't run and pass in this run: ${missing.join(", ")}` : "";
};

/**
 * Opens, updates or closes the workflow's ci-failure issue for this run.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ status: string, key?: string, allowClose?: boolean }} options The run's outcome
 *   (failure, success or skipped), the issue's scope key, and whether a passing run may close it.
 */
export const report = async (
  { github, context, core },
  { status, key = "", allowClose = true },
) => {
  if (status === "skipped") {
    summary(["Run skipped updating any `ci-failure` issue."]);
    return;
  }
  const { owner, repo } = context.repo;
  const title = key.trim()
    ? `ci-failure: ${context.workflow} (${key.trim()})`
    : `ci-failure: ${context.workflow}`;
  const runUrl = `${context.serverUrl}/${owner}/${repo}/actions/runs/${context.runId}`;
  /** @type {Issue[]} */
  const open = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    labels: "ci-failure",
    per_page: 100,
  });
  const issue = open.find((item) => item.title === title && !item.pull_request);
  if (status !== "failure" && !issue) {
    summary(["No open `ci-failure` issue for this workflow."]);
    return;
  }
  // Only now: a passing run with no issue to close has no use for its jobs.
  /** @type {Job[]} */
  const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
    owner,
    repo,
    run_id: context.runId,
    per_page: 100,
  });
  // With no issue, a run that didn't fail ended above.
  if (issue && status !== "failure") {
    const keep = async () => {
      if (!allowClose) return "one or more jobs in this run were skipped";
      /** @type {Comment[]} */
      const comments = await github.paginate(github.rest.issues.listComments, {
        owner,
        repo,
        issue_number: issue.number,
        per_page: 100,
      });
      const reason = keepOpenReason(
        reportedJobs([issue.body, ...comments.map((c) => c.body)]),
        jobs,
      );
      if (reason || context.eventName !== "push") return reason;
      // The pushed branch's tip (a release/* push is checked against release/*, not main).
      const pushed = context.ref?.startsWith("refs/heads/")
        ? context.ref.slice("refs/heads/".length)
        : "";
      const name = pushed || (await github.rest.repos.get({ owner, repo })).data.default_branch;
      const { data: branch } = await github.rest.repos.getBranch({ owner, repo, branch: name });
      return context.sha === branch.commit.sha
        ? ""
        : `${context.sha.slice(0, 7)} is behind ${name} at ${branch.commit.sha.slice(0, 7)}`;
    };
    const reason = await keep();
    if (reason) {
      core.notice(`Kept #${issue.number} open: ${reason}.`);
      summary([`Kept [#${issue.number}](${issue.html_url}) open: ${reason}.`]);
      return;
    }
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issue.number,
      body: `Fixed: [this run](${runUrl}) passed.`,
    });
    await github.rest.issues.update({
      owner,
      repo,
      issue_number: issue.number,
      state: "closed",
      state_reason: "completed",
    });
    summary([
      `Closed [#${issue.number}](${issue.html_url}) after passing [run ${context.runNumber}](${runUrl}).`,
    ]);
    return;
  }
  const failed = jobs.filter((job) => FAILED.has(job.conclusion ?? ""));
  const lines = failed.length
    ? failed.map((job) => `- [${job.name}](${job.html_url}): ${job.conclusion}`)
    : ["- See the run for details."];
  const body = [
    `[${context.workflow} run ${context.runNumber}](${runUrl}) failed on \`${context.ref}\` at ${context.sha.slice(0, 7)}.`,
    "",
    ...lines,
  ].join("\n");
  const tracked = issue
    ? (await github.rest.issues.createComment({ owner, repo, issue_number: issue.number, body }),
      issue)
    : (await github.rest.issues.create({ owner, repo, title, body, labels: ["ci-failure"] })).data;
  summary([
    `${issue ? "Updated" : "Opened"} [#${tracked.number}](${tracked.html_url}) for \`${title}\`.`,
    "",
    ...lines,
  ]);
};
