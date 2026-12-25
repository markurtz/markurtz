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
export const FULL_LABEL = "ci:full";
/** Events that always run in full: a merge queue entry, or a run started by hand. */
const FULL_EVENTS = new Set(["merge_group", "workflow_dispatch"]);

/**
 * The gate's outputs, each a string.
 *
 * @param {{ event: string, labels?: string[] }} pr The event, and for a PR its label names.
 */
export const decide = ({ event, labels = [] }) => {
  if (FULL_EVENTS.has(event)) return { full: "true", level: "sanity" };
  const full = labels.includes(FULL_LABEL);
  return { full: String(full), level: full ? "weekly" : "sanity" };
};

/**
 * Reads the PR's labels, and sets the gate's outputs.
 *
 * @param {{ github: any, context: any, core: any }} api What actions/github-script passes in.
 * @param {{ event: string, number: number }} pr The event name and the PR number.
 * @returns {Promise<Record<string, string>>} The outputs it set.
 */
export const readLabels = async ({ github, context, core }, { event, number }) => {
  // The labels matter only to a pull request's own events.
  const labels = FULL_EVENTS.has(event)
    ? []
    : await github.paginate(github.rest.issues.listLabelsOnIssue, {
        ...context.repo,
        per_page: 100,
        issue_number: number,
      });
  const outputs = decide({
    event,
    labels: labels.map((/** @type {{ name: string }} */ l) => l.name),
  });
  for (const [key, value] of Object.entries(outputs)) core.setOutput(key, value);
  return outputs;
};
