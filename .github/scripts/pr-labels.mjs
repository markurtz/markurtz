// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What pr.yml's gate reads from a PR, through actions/github-script: whether it carries the
 * ci:full label. The labels come live from the API, since a
 * re-run replays the original event, whose label list is frozen at the time of the push.
 *
 * @module
 */

/** The label that runs every block at the weekly level. */
const FULL_LABEL = "ci:full";

/**
 * Reads the PR's labels, and sets the gate's outputs.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ event: string, number: number }} pr The event name and the PR number.
 * @returns {Promise<Record<string, string>>} The outputs it set.
 */
export const readLabels = async ({ github, context, core }, { event, number }) => {
  // A run started by hand is always full, and has no pull request to read labels from.
  const byHand = event === "workflow_dispatch";
  const labels = byHand
    ? []
    : await github.paginate(github.rest.issues.listLabelsOnIssue, {
        ...context.repo,
        per_page: 100,
        issue_number: number,
      });
  const labeled = labels.some((/** @type {{ name: string }} */ l) => l.name === FULL_LABEL);
  const outputs = {
    full: String(byHand || labeled),
    level: labeled && !byHand ? "weekly" : "sanity",
  };
  for (const [key, value] of Object.entries(outputs)) core.setOutput(key, value);
  return outputs;
};
