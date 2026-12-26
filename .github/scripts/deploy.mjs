// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The production site's build, which workers.yml deploys to markurtz.com: the newest release's
 * code, built in its own worktree with its own Worker config, with main's content (content.mjs)
 * copied in. Content goes live with no release:
 * a content merge deploys production by itself, and a release deploys new code with the content
 * already on main. Content that has held facts, or that the released code can't build, waits; the
 * site keeps the content it has (a release still puts its code live with it), and workers.yml's
 * notice job keeps one issue saying why. Each deploy that puts content live notes the content's
 * commit on its GitHub deployment (`note`), and what is live is read from those notes alone.
 *
 * `check` opens what workers.yml just deployed: the home page, each page whose content changed,
 * and with --client the client page and the Worker's refusal of a made-up link.
 *
 * Usage: node .github/scripts/deploy.mjs root | changed | try | note <content commit>
 *        node .github/scripts/deploy.mjs check <origin> [--site[=true|false]] [--client[=true|false]]
 *
 * @module
 */

import { pathToFileURL } from "node:url";
import { buildRoot, contentChange, tryContent } from "./deploy-build.mjs";
import { checkLive } from "./deploy-check.mjs";
import { noteLive, readLive } from "./deploy-live.mjs";
import { counted } from "./deploy-run.mjs";
import { addOutput, addSummary } from "./summary.mjs";

/**
 * The command line:
 *
 * - `root` builds the site's root, writing the outputs `site` (true or false), `fresh` (whether
 *   the site went out with the run's own content), `content`, `pages` and `waiting` (JSON) for
 *   workers.yml. CONTENT_ONLY=true is a content merge's deploy, and
 *   CONTENT_DEPLOYS=off pauses content.
 * - `changed` says whether a content merge has anything for production: the output `deploy`.
 *   Both it and `root` fail when production's deploy history can't be read.
 * - `note <commit>` notes on this run's production deployment that the commit's content went
 *   live (noteLive), which the next deploys and the Site manager's clean-up read.
 * - `try` builds the newest release with this checkout's content, for a pull request: the
 *   outputs `live` (true or false) and `why`. It never fails for the content.
 * - `check <origin> [--site] [--client]` checks what was deployed there, and with PAGES (the
 *   `pages` output) each changed page.
 *
 * @param {string[]} argv The arguments after the script.
 * @param {Parameters<typeof buildRoot>[0] & Parameters<typeof checkLive>[2] &
 *   Parameters<typeof noteLive>[1] & Parameters<typeof readLive>[0]} [options] Passed to
 *   buildRoot, checkLive and noteLive (a test's fakes), and where production's deploys are read
 *   from.
 * @returns {Promise<number>} The exit code.
 */
export const main = async (argv, options = {}) => {
  if (argv[0] === "root") {
    const contentOnly = process.env.CONTENT_ONLY === "true";
    const paused = process.env.CONTENT_DEPLOYS === "off";
    const read = await readLive(options);
    if (!read) return 1;
    const root = buildRoot({ ...options, live: read.live, contentOnly, paused });
    addOutput({
      site: String(root.site),
      fresh: String(root.fresh),
      content: root.content ?? "",
      pages: JSON.stringify(root.pages),
      waiting: root.waiting ? JSON.stringify(root.waiting) : "",
    });
    return 0;
  }
  if (argv[0] === "note" && /^[0-9a-f]{40}$/.test(argv[1] ?? "")) {
    const wrong = await noteLive(argv[1] ?? "", options);
    if (wrong) console.error(`::error::Can't note the live content on the deployment: ${wrong}`);
    else console.log(`Noted ${argv[1]?.slice(0, 7)}'s content as live on this run's deployment.`);
    return wrong ? 1 : 0;
  }
  if (argv[0] === "changed") {
    const read = await readLive(options);
    if (!read) return 1;
    const change = contentChange({ ...options, live: read.live });
    console.log(
      change.deploy
        ? `Content changed since what is live:\n${change.files.join("\n")}`
        : "No content to put live.",
    );
    addSummary([
      `- content deploy: ${change.deploy ? counted(change.files.length, "file") : "none"}`,
    ]);
    addOutput({ deploy: String(change.deploy) });
    return 0;
  }
  if (argv[0] === "try") {
    const result = tryContent(options);
    console.log(`The content ${result.why}.`);
    addSummary([`- content: ${result.why}`]);
    addOutput({ live: String(result.live), why: result.why });
    return 0;
  }
  if (argv[0] === "check" && argv[1]?.startsWith("https://")) {
    const on = (/** @type {string} */ flag) => argv.includes(flag) || argv.includes(`${flag}=true`);
    const pages = JSON.parse(process.env.PAGES || "[]");
    const parts = { site: on("--site"), client: on("--client"), pages };
    const problems = await checkLive(argv[1].replace(/\/+$/, ""), parts, options);
    for (const problem of problems) console.error(`::error::${problem}`);
    if (!parts.site && !parts.client)
      console.log(`${argv[1]}: nothing was deployed, so nothing to check`);
    else if (!problems.length) console.log(`${argv[1]}: what was deployed answers`);
    return problems.length ? 1 : 0;
  }
  console.error(
    "usage: node .github/scripts/deploy.mjs root | changed | try | note <content commit> | check <https://origin> [--site] [--client]",
  );
  return 2;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.exitCode = await main(process.argv.slice(2));
