// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The PR report pr-report.yml keeps on each PR through actions/github-script: one comment, found by
 * its marker, that it rewrites after every pr.yml run.
 *
 * @module
 */

/** The first line of the report comment, which finds it again. */
export const MARKER = "<!-- pr-report -->";

/** pr.yml's job that builds a change to content with the newest release's code. */
export const RELEASED_JOB = "Released code";

/**
 * Whether the run's content goes live on merge, from which of the Released code job's last two
 * steps ran, or "" when the change has no content (or the job didn't get that far).
 *
 * @param {{ name: string, steps?: { name: string, conclusion: string | null }[] }[]} jobs The
 *   run's jobs, as the API lists them.
 */
export const contentLine = (jobs) => {
  const steps = jobs.find((job) => job.name === RELEASED_JOB)?.steps ?? [];
  const ran = (/** @type {string} */ name) =>
    steps.some((step) => step.name === name && step.conclusion === "success");
  if (ran("Content goes live on merge")) return "goes live on markurtz.com when this merges";
  if (ran("Content waits for a release"))
    return "waits: it doesn't go live on merge (the Released code job says why)";
  return "";
};

/**
 * The report's text.
 *
 * @param {{ conclusion: string, runUrl: string, content?: string }} run The finished pr.yml run,
 *   and what its content does on merge.
 */
export const reportBody = ({ conclusion, runUrl, content = "" }) =>
  [
    MARKER,
    "### PR report",
    "",
    `- **CI:** [${conclusion}](${runUrl})`,
    ...(content ? [`- **Content:** ${content}`] : []),
  ].join("\n");

/**
 * Updates the PR's report comment, or adds it.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ number: number, conclusion: string, runUrl: string, runId?: number }} run The PR
 *   and its finished run, whose jobs say what its content does on merge.
 * @returns {Promise<"updated" | "created">} What it did.
 */
export const upsertReport = async ({ github, context }, { number, conclusion, runUrl, runId }) => {
  const { owner, repo } = context.repo;
  const jobs = runId
    ? await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
        owner,
        repo,
        run_id: runId,
        per_page: 100,
      })
    : [];
  const body = reportBody({ conclusion, runUrl, content: contentLine(jobs) });
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: number,
    per_page: 100,
  });
  const mine = comments.find((c) => c.user?.type === "Bot" && c.body?.startsWith(MARKER));
  if (mine) {
    await github.rest.issues.updateComment({ owner, repo, comment_id: mine.id, body });
    return "updated";
  }
  await github.rest.issues.createComment({ owner, repo, issue_number: number, body });
  return "created";
};
