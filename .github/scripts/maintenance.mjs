// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The yearly policy review maintenance.yml opens through actions/github-script: one issue a year,
 * with the checklist that keeps the repository's policies true.
 *
 * @module
 */

import { addSummary } from "./summary.mjs";

/** The review issue's title for a year. */
export const titleFor = (/** @type {string | number} */ year) => `Yearly policy review ${year}`;

/**
 * The review issue's checklist.
 *
 * @param {string} today The day it opens, YYYY-MM-DD.
 */
export const reviewBody = (today) =>
  [
    "Once a year, review the repository's policies so they stay true:",
    "",
    "- [ ] .github/SECURITY.md: the scope, the response times and the reporting link",
    "- [ ] .github/ACCESSIBILITY.md and the site's accessibility page: known limitations and the review date",
    "- [ ] Account security: GitHub and every service the site uses sign in with 2FA",
    "- [ ] Repository settings: run `mise run scan --settings` with an admin login and apply or fix any drift",
    "",
    `Set \`last-reviewed\` in \`.github/security-insights.yml\` to ${today}, and close this issue with the pull request.`,
  ].join("\n");

/**
 * Opens this year's review issue, unless one with its title exists, open or closed.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ now?: number }} [options] The time it runs at.
 * @returns {Promise<boolean>} Whether it opened one.
 */
export const openPolicyReview = async ({ github, context }, { now = Date.now() } = {}) => {
  const { owner, repo } = context.repo;
  const today = new Date(now).toISOString().slice(0, 10);
  const title = titleFor(today.slice(0, 4));
  // Only what changed this year: the year's own issue was opened in it, and the rest of the
  // repo's issues and pull requests need not be read.
  /** @type {{ title: string, pull_request?: object }[]} */
  const issues = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "all",
    // Only the workflow's own issue counts: another author's with the same title doesn't stand in.
    creator: "github-actions[bot]",
    since: `${today.slice(0, 4)}-01-01T00:00:00Z`,
    per_page: 100,
  });
  if (issues.some((issue) => issue.title === title && !issue.pull_request)) {
    addSummary([`- Policy review issue already exists for \`${today.slice(0, 4)}\``]);
    return false;
  }
  await github.rest.issues.create({ owner, repo, title, body: reviewBody(today) });
  addSummary([`- Opened \`${title}\``]);
  return true;
};
