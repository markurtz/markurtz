// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The one issue that says content is waiting on a release, which workers.yml's notice job opens,
 * updates and closes after each production deploy (deploy.mjs says what waits).
 *
 * @module
 */

/** @typedef {import("./deploy-build.mjs").Waiting} Waiting */

/** The title of the one open issue that says content is waiting. */
const WAITING_TITLE = "Content waiting on a release";

/**
 * The waiting issue's text.
 *
 * @param {Waiting} waiting Why the content waits.
 * @param {string} runUrl The deploy's run.
 */
const waitingBody = (waiting, runUrl) => {
  const commit = waiting.commit.slice(0, 7);
  const why =
    waiting.reason === "held"
      ? [
          `It still has held facts, which never go live:`,
          "",
          ...waiting.marks.map((m) => `- \`${m}\``),
        ]
      : [
          `It doesn't build with ${waiting.tag}'s code, though the content live now does, so it most likely needs code that isn't released yet. [The deploy's run](${runUrl}) has the error.`,
        ];
  return [
    `The content on \`main\` at ${commit} isn't live on markurtz.com yet, which keeps the content it has.`,
    "",
    ...why,
    "",
    "The content that waits:",
    "",
    ...(waiting.files.length
      ? waiting.files.map((f) => `- \`${f}\``)
      : ["- (no files differ from what is live)"]),
    "",
    `The next content merge, release or Sunday deploy tries again, as does a rerun of [the deploy's run](${runUrl}); this issue closes itself once the content goes live.`,
  ].join("\n");
};

/**
 * Keeps the one waiting issue in step with production's deploy, through actions/github-script:
 * content that waits opens it or rewrites it, and a deploy that put content live closes it.
 *
 * @param {{ github: any, context: any }} api What actions/github-script passes in.
 * @param {{ waiting?: Waiting, deployed: boolean }} outcome Why the content waits, or whether
 *   the site was deployed.
 * @returns {Promise<"opened" | "updated" | "closed" | "none">} What it did.
 */
export const notice = async ({ github, context }, { waiting, deployed }) => {
  const { owner, repo } = context.repo;
  const runUrl = `${context.serverUrl}/${owner}/${repo}/actions/runs/${context.runId}`;
  /** @type {{ number: number, title: string, body?: string | null, html_url: string, pull_request?: object }[]} */
  const open = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const issue = open.find((item) => item.title === WAITING_TITLE && !item.pull_request);
  if (waiting) {
    const body = waitingBody(waiting, runUrl);
    if (issue) {
      await github.rest.issues.update({ owner, repo, issue_number: issue.number, body });
      return "updated";
    }
    await github.rest.issues.create({ owner, repo, title: WAITING_TITLE, body });
    return "opened";
  }
  if (!deployed || !issue) return "none";
  await github.rest.issues.createComment({
    owner,
    repo,
    issue_number: issue.number,
    body: `The content is live: [this deploy](${runUrl}) put it on markurtz.com.`,
  });
  await github.rest.issues.update({
    owner,
    repo,
    issue_number: issue.number,
    state: "closed",
    state_reason: "completed",
  });
  return "closed";
};
