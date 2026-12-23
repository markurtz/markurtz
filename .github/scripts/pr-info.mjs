// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The PR behind a finished pr.yml run, for workflow_run jobs (pr-report.yml), run by the pr-info
 * action through actions/github-script. It comes from the GitHub API, never from the run's
 * artifacts, which the PR's own copy of pr.yml could have written.
 *
 * @module
 */

/** The action's outputs when no open PR has the run's head commit. */
export const NO_PR = Object.freeze({ number: "" });

/**
 * The open PR whose head is this commit on this repository, or undefined.
 *
 * @param {any[]} pulls Open PRs, as the API lists them.
 * @param {string} headSha The run's head commit.
 * @param {string} headRepo The run's head repository, owner/name.
 */
export const matchPr = (pulls, headSha, headRepo) =>
  pulls.find((pr) => pr.head.sha === headSha && pr.head.repo?.full_name === headRepo);

/**
 * Looks up the run's PR and sets the action's output: its number.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ headSha: string, headRepo: string }} run The finished pr.yml run.
 * @returns {Promise<Record<string, string>>} The outputs it set.
 */
export const lookUp = async ({ github, context, core }, { headSha, headRepo }) => {
  const { owner, repo } = context.repo;
  const pulls = await github.paginate(github.rest.pulls.list, {
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const pr = matchPr(pulls, headSha, headRepo);
  if (!pr) core.notice(`No open PR has head ${headSha}; it was closed or has moved on`);
  const outputs = pr ? { number: String(pr.number) } : { ...NO_PR };
  for (const [key, value] of Object.entries(outputs)) core.setOutput(key, value);
  return outputs;
};
