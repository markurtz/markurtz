// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * periodic.yml's two decisions, run through actions/github-script: which level a run tests at
 * (and whether an unchanged nightly can skip), and, on Sundays, an issue for any run in the past
 * week that failed to start. A run that fails to start runs no job, so no failure notice of its
 * own ever reports it.
 *
 * @module
 */

import { addSummary } from "./summary.mjs";

/** periodic.yml's Sunday schedule, which tests at the weekly level. */
export const WEEKLY_CRON = "23 6 * * 0";
/** The workflow whose last green run on main an unchanged nightly skips against. */
const WORKFLOW = "periodic.yml";
/** How far back the Sunday check looks, in days. */
const LOOKBACK_DAYS = 7;
/** The conclusion GitHub gives a run that failed before any job started. */
const STARTUP_FAILURE = "startup_failure";
/** The label the failure notices share. */
export const LABEL = "ci-failure";
/** The one issue that lists the runs that failed to start, whatever day a run looks. */
export const STARTUP_TITLE = "startup-failure: runs that failed to start";
/** The most runs GitHub lists for a search by date. */
const MOST_RUNS = 1000;
const DAY_MS = 86_400_000;

/**
 * The level a run tests at: the one asked for, weekly on the Sunday schedule, else nightly.
 *
 * @param {{ input?: string, schedule?: string }} run The dispatch input and the schedule that fired.
 */
export const levelOf = ({ input = "", schedule = "" }) =>
  input || (schedule === WEEKLY_CRON ? "weekly" : "nightly");

/**
 * Picks the level, skips a scheduled nightly when main hasn't changed since the last green
 * scheduled run (a weekly one tests and checks dev too),
 * and sets the `level` and `run` outputs.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ input?: string, schedule?: string }} run The dispatch input and the schedule that fired.
 * @returns {Promise<{ level: string, run: boolean }>} What it decided.
 */
export const plan = async ({ github, context, core }, { input = "", schedule = "" }) => {
  const level = levelOf({ input, schedule });
  let run = true;
  if (level === "nightly" && !input) {
    const { data } = await github.rest.actions.listWorkflowRuns({
      ...context.repo,
      workflow_id: WORKFLOW,
      branch: "main",
      // A scheduled run only: a dispatched one (a dry run, say) may have skipped the tests.
      event: "schedule",
      status: "success",
      per_page: 1,
    });
    if (data.workflow_runs[0]?.head_sha === context.sha) {
      run = false;
      core.notice("main is unchanged since the last green run; skipping");
    }
  }
  core.setOutput("level", level);
  core.setOutput("run", String(run));
  addSummary([`- level: ${level}, run: ${run}`]);
  return { level, run };
};

/** A day as YYYY-MM-DD. */
const dayOf = (/** @type {string | number | Date} */ time) =>
  new Date(time).toISOString().slice(0, 10);

/**
 * The issue's line for a run that failed to start.
 *
 * @param {any} run A run, as the API lists it.
 */
export const runLine = (run) =>
  `- [${run.name} #${run.run_number}](${run.html_url}) on \`${run.head_branch}\` at ${run.head_sha.slice(0, 7)}, ${dayOf(run.created_at)} (${run.event})`;

/**
 * Lists the past week's runs that failed to start in one issue: it opens the issue, or adds to
 * the open one the runs it doesn't list yet, so a second look in the same week never opens a
 * second issue.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ now?: number }} [options] The time to count the week back from.
 * @returns {Promise<number>} How many runs failed to start.
 */
export const reportStartupFailures = async ({ github, context }, { now = Date.now() } = {}) => {
  const { owner, repo } = context.repo;
  const since = dayOf(now - LOOKBACK_DAYS * DAY_MS);
  /** @type {{ conclusion: string | null, html_url: string, name: string, path: string, created_at: string }[]} */
  const runs = await github.paginate(github.rest.actions.listWorkflowRunsForRepo, {
    owner,
    repo,
    created: `>=${since}`,
    per_page: 100,
  });
  // GitHub lists no more than this for a date; a busier week's oldest runs are not looked at.
  if (runs.length >= MOST_RUNS)
    console.log(`::warning::More than ${MOST_RUNS} runs since ${since}: the oldest were not read`);
  const failed = runs.filter((run) => run.conclusion === STARTUP_FAILURE);
  if (!failed.length) {
    addSummary([`- No run failed to start since ${since}.`]);
    return 0;
  }
  const title = STARTUP_TITLE;
  /** @type {{ number: number, title: string, body?: string | null, html_url: string, pull_request?: object }[]} */
  const open = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    labels: LABEL,
    per_page: 100,
  });
  const issue = open.find((item) => item.title === title && !item.pull_request);
  if (issue) {
    /** @type {{ body?: string | null }[]} */
    const comments = await github.paginate(github.rest.issues.listComments, {
      owner,
      repo,
      issue_number: issue.number,
      per_page: 100,
    });
    const listed = [issue.body, ...comments.map((c) => c.body)].join("\n");
    const fresh = failed.filter((run) => !listed.includes(`(${run.html_url})`));
    if (fresh.length)
      await github.rest.issues.createComment({
        owner,
        repo,
        issue_number: issue.number,
        body: ["More runs failed to start:", "", ...fresh.map(runLine)].join("\n"),
      });
    addSummary([
      fresh.length
        ? `- Added ${fresh.length} run(s) that failed to start to [#${issue.number}](${issue.html_url}).`
        : `- [#${issue.number}](${issue.html_url}) already lists this week's runs that failed to start.`,
    ]);
    return failed.length;
  }
  const lines = failed.map(runLine);
  const body = [
    `${failed.length} run(s) since ${since} failed to start, so none of their jobs ran and no failure notice of theirs was sent.`,
    "A workflow that can't be read (a bad `uses:`, an unknown key or a missing reusable workflow) does this. Fix it, then close this issue.",
    "",
    ...lines,
  ].join("\n");
  const { data } = await github.rest.issues.create({ owner, repo, title, body, labels: [LABEL] });
  addSummary([
    `- Opened [#${data.number}](${data.html_url}) for ${failed.length} run(s) that failed to start.`,
    ...lines,
  ]);
  return failed.length;
};
