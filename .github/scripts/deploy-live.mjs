// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What is live on markurtz.com, for the production deploy (deploy.mjs). Each deploy that puts
 * content live notes the content's commit on its GitHub deployment, and what is live is read from
 * those notes alone: the newest noted commit on main, or the newest release before any note.
 *
 * @module
 */

import {
  isAncestor,
  MAIN,
  needMain,
  newestRelease,
  retry,
  sh,
  tryGit,
  WAIT_MS,
} from "./deploy-run.mjs";

/** Production's GitHub environment, whose deploys say what is live. */
const PRODUCTION = "cloudflare-production";

/**
 * The note a deploy that put content live leaves on its GitHub deployment, as a status's
 * description: the content commit the site was built with. A deploy whose content waits, or that
 * built nothing, leaves none, so its own commit never counts as live. The Site manager's clean-up
 * (tools/manage/src/catalog/upkeep.ts) reads the same note.
 *
 * @param {string} content The content commit, in full.
 */
export const liveNote = (content) => `Live content ${content}`;

/**
 * The content commit a status's description says went live, or undefined.
 *
 * @param {unknown} description A deployment status's description.
 * @returns {string | undefined}
 */
const notedContent = (description) =>
  /^Live content ([0-9a-f]{40})$/.exec(typeof description === "string" ? description : "")?.[1];

/** How many of production's deploys are read, newest first, to find the one live now: one page. */
const MAX_DEPLOYS = 100;

/**
 * Whether GitHub refused a request for good: a token it doesn't take or a thing that isn't there
 * answers the same however often it is asked. A rate limit (403 or 429) or a server error may pass.
 *
 * @param {unknown} error What a request threw.
 */
const refused = (error) =>
  [400, 401, 404, 422].includes(/** @type {{ status?: number }} */ (error)?.status ?? 0);

/**
 * Reads GitHub's REST API with the run's token. A request with a body sends it as JSON, and a
 * request's own headers are kept.
 *
 * @param {typeof fetch} get The fetch to use.
 * @param {string} token The token.
 * @returns {(url: string, init?: RequestInit) => Promise<any>}
 */
const githubApi =
  (get, token) =>
  async (url, init = {}) => {
    const headers = {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      ...(init.body !== undefined && { "content-type": "application/json" }),
      ...Object.fromEntries(new Headers(init.headers)),
    };
    const response = await get(url, { ...init, headers });
    if (!response.ok)
      throw Object.assign(new Error(`${url} answered ${response.status}`), {
        status: response.status,
      });
    return response.json();
  };

/**
 * The content commits production's deploys put live, newest first, from the notes on GitHub's
 * deployment history (liveNote): production's deploys are read newest first until one has a note
 * that `keep` accepts, at most MAX_DEPLOYS of them, so a note a deploy off main left (a release
 * branch's) doesn't hide the one before it. Empty when none has a note. Each read is tried again
 * while GitHub doesn't answer; a history that still can't be read throws, as what is live can't be
 * told without it.
 *
 * @param {{ get?: typeof fetch, token?: string, repo?: string, wait?: number,
 *   keep: (sha: string) => boolean }} options The fetch to use, the token (deployments read),
 *   the repository, the wait between tries, and which noted commit ends the search.
 * @returns {Promise<string[]>}
 */
const deployedShas = async ({
  get = fetch,
  token = process.env.GITHUB_TOKEN ?? "",
  repo = process.env.GITHUB_REPOSITORY ?? "markurtz/markurtz",
  wait = WAIT_MS,
  keep,
}) => {
  const api = `https://api.github.com/repos/${repo}/deployments`;
  const once = githubApi(get, token);
  /** @param {string} url */
  const read = (url) =>
    retry(() => once(url), { wait, final: refused }).catch((wrong) => {
      throw new Error(`Can't read production's deploys: ${String(wrong)}`, { cause: wrong });
    });
  /** @type {string[]} */
  const noted = [];
  const deploys = await read(`${api}?environment=${PRODUCTION}&per_page=${MAX_DEPLOYS}`);
  for (const { id } of deploys) {
    // oxlint-disable-next-line no-await-in-loop -- newest first, stopping at the note kept
    const statuses = await read(`${api}/${id}/statuses?per_page=100`);
    const content = statuses
      .map((/** @type {{ description?: string }} */ s) => notedContent(s.description))
      .find(Boolean);
    if (content) noted.push(content);
    if (content && keep(content)) return noted;
  }
  return noted;
};

/**
 * Notes on this run's production deployment the content commit it put live (liveNote), as a
 * status, trying again while GitHub doesn't answer.
 *
 * @param {string} content The content commit the site was built with.
 * @param {{ get?: typeof fetch, token?: string, repo?: string, sha?: string, runUrl?: string,
 *   wait?: number }} [options] The fetch to use, the token (deployments write), the repository,
 *   the run's commit (its deployment's), the run's page, and the wait between tries.
 * @returns {Promise<string>} What went wrong at the last try, or "".
 */
export const noteLive = async (
  content,
  {
    get = fetch,
    token = process.env.GITHUB_TOKEN ?? "",
    repo = process.env.GITHUB_REPOSITORY ?? "markurtz/markurtz",
    sha = process.env.GITHUB_SHA ?? "",
    runUrl = `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`,
    wait = WAIT_MS,
  } = {},
) => {
  const api = `https://api.github.com/repos/${repo}/deployments`;
  const read = githubApi(get, token);
  const note = async () => {
    // The job's own deployment: GitHub makes one for each job that names the environment.
    const [deploy] = await read(`${api}?environment=${PRODUCTION}&sha=${sha}&per_page=1`);
    if (!deploy) throw new Error(`production has no deployment for ${sha}`);
    const body = JSON.stringify({
      state: "in_progress",
      description: liveNote(content),
      log_url: runUrl,
    });
    await read(`${api}/${deploy.id}/statuses`, { method: "POST", body });
    return "";
  };
  return retry(note, { wait, final: refused }).catch(String);
};

/**
 * The content live now, from the notes on production's deploys: the newest noted commit on main.
 * Before any deploy on main has noted its content, production served the newest release with its
 * own content, so that release's commit is what is live. Throws when production's deploys can't
 * be read.
 *
 * @param {{ run?: typeof sh, cwd?: string } & Omit<Parameters<typeof deployedShas>[0], "keep"> &
 *   { deploys?: typeof deployedShas }} options
 * @returns {Promise<string | undefined>}
 */
const lookUpLive = async (options) => {
  const run = options.run ?? sh;
  const cwd = options.cwd ?? process.cwd();
  needMain(run, cwd);
  const keep = (/** @type {string} */ sha) => isAncestor(run, cwd, sha, MAIN);
  const shas = await (options.deploys ?? deployedShas)({ ...options, keep });
  // The history stops at the first note on main, so that one is the last it gives.
  const noted = shas.at(-1);
  if (noted && keep(noted)) return noted;
  const tag = newestRelease(
    run("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd, capture: true }),
  );
  const commit = tag && tryGit(run, cwd, ["rev-list", "-n", "1", tag])?.trim();
  return commit && keep(commit) ? commit : undefined;
};

/**
 * What is live, for `root` and `changed`, or undefined after saying why it can't be told: a
 * deploy that can't tell what is live stops, so it never puts paused, older or off-main content
 * live.
 *
 * @param {Parameters<typeof lookUpLive>[0]} options
 * @returns {Promise<{ live: string | undefined } | undefined>}
 */
export const readLive = async (options) => {
  try {
    return { live: await lookUpLive(options) };
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
};
