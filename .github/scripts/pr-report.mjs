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

/**
 * The report's text.
 *
 * @param {{ conclusion: string, runUrl: string }} run The finished pr.yml run.
 */
export const reportBody = ({ conclusion, runUrl }) =>
  [MARKER, "### PR report", "", `- **CI:** [${conclusion}](${runUrl})`].join("\n");

/**
 * Updates the PR's report comment, or adds it.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ number: number, conclusion: string, runUrl: string }} run The PR and its finished run.
 * @returns {Promise<"updated" | "created">} What it did.
 */
export const upsertReport = async ({ github, context }, { number, conclusion, runUrl }) => {
  const { owner, repo } = context.repo;
  const body = reportBody({ conclusion, runUrl });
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
