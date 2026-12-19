// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Trusted facts about the PR behind a finished pr.yml run, for workflow_run jobs (pr-report.yml),
 * run by the pr-info action through actions/github-script. Everything comes from the GitHub API,
 * never from the run's artifacts, which the PR's own copy of pr.yml could have written.
 *
 * @module
 */

/** The label that opts a same-repo bot PR into docs previews. */
export const PREVIEW_LABEL = "preview";
/** The artifact pr.yml uploads when it built the site. */
export const SITE_ARTIFACT = "site";

/** The action's outputs when no open PR has the run's head commit. */
export const NO_PR = Object.freeze({
  number: "",
  "same-repo": "false",
  "has-site": "false",
  "author-is-bot": "false",
  "has-preview-label": "false",
});

/** A bot account: the API's type, or a `[bot]` login. */
export const isBot = (user) => user.type === "Bot" || user.login.endsWith("[bot]");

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
 * The action's outputs for a matched PR, each a string.
 *
 * @param {any} pr The matched PR.
 * @param {{ name: string, expired: boolean }[]} artifacts The run's artifacts.
 * @param {{ repo: string, headRepo: string }} where This repository and the PR's head repository.
 */
export const factsOf = (pr, artifacts, { repo, headRepo }) => ({
  number: String(pr.number),
  "same-repo": String(headRepo === repo),
  "has-site": String(artifacts.some((a) => a.name === SITE_ARTIFACT && !a.expired)),
  "author-is-bot": String(isBot(pr.user)),
  "has-preview-label": String((pr.labels ?? []).some((label) => label.name === PREVIEW_LABEL)),
});

/**
 * Looks up the run's PR and artifacts and sets the action's outputs.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ runId: number, headSha: string, headRepo: string }} run The finished pr.yml run.
 * @returns {Promise<Record<string, string>>} The outputs it set.
 */
export const lookUp = async ({ github, context, core }, { runId, headSha, headRepo }) => {
  const { owner, repo } = context.repo;
  const pulls = await github.paginate(github.rest.pulls.list, {
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const pr = matchPr(pulls, headSha, headRepo);
  let outputs = { ...NO_PR };
  if (pr) {
    const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts, {
      owner,
      repo,
      run_id: runId,
      per_page: 100,
    });
    outputs = factsOf(pr, artifacts, { repo: `${owner}/${repo}`, headRepo });
  } else {
    core.notice(`No open PR has head ${headSha}; it was closed or has moved on`);
  }
  for (const [key, value] of Object.entries(outputs)) core.setOutput(key, value);
  return outputs;
};
