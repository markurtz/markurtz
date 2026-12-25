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

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { CONTENT_PATHS } from "./content.mjs";
import { heldIn } from "./release.mjs";
import { addSummary } from "./summary.mjs";

/** The site's build folder, in every checkout. */
export const WEB_DIST = "apps/web/dist";

/** What a site build leaves: its output and Astro's caches. */
const BUILD_LEFTOVERS = [WEB_DIST, "apps/web/.astro", "apps/web/node_modules/.astro"];

/** The site's Worker config, which workers.yml deploys the site with. */
export const SITE_CONFIG = "apps/web/wrangler.jsonc";

/** The client page, in every build. */
export const CLIENT_PAGE = "/studio/clients/";

/**
 * A count with its word, as a summary says it: "1 file", "2 files".
 *
 * @param {number} n
 * @param {string} word
 */
const counted = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A release's tag: v and three numbers, so neither a pre-release nor a tag such as vnext. */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/**
 * The newest release tag, or undefined: a prerelease and any other tag that starts with v are
 * skipped, so neither is ever built for production.
 *
 * @param {string} tags `git tag --list 'v*' --sort=-v:refname`, newest first.
 */
export const newestRelease = (tags) =>
  tags
    .split("\n")
    .map((tag) => tag.trim())
    .find((tag) => RELEASE_TAG.test(tag));

/**
 * Runs a command, streaming its output, or returns its output when `capture` is set.
 *
 * @param {string} cmd The command.
 * @param {string[]} args Its arguments.
 * @param {{ cwd: string, capture?: boolean }} options Where it runs, and whether to return stdout.
 * @returns {string} Its output when captured, else "".
 */
export const sh = (cmd, args, { cwd, capture = false }) =>
  capture
    ? execFileSync(cmd, args, { cwd, encoding: "utf8" })
    : (execFileSync(cmd, args, { cwd, stdio: "inherit" }), "");

/**
 * Moves a folder, replacing whatever is at `to`; across file systems (EXDEV), copies it instead.
 *
 * @param {string} from The folder.
 * @param {string} to Where it goes.
 * @param {typeof renameSync} [rename] The rename to use (a test passes one that fails).
 */
export const moveFolder = (from, to, rename = renameSync) => {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  try {
    rename(from, to);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EXDEV") throw error;
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    rmSync(from, { recursive: true, force: true });
  }
};

/**
 * Runs git in a checkout, giving its output, or undefined when it fails (an unknown commit, a
 * commit that isn't an ancestor).
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 * @param {string[]} args git's arguments.
 * @returns {string | undefined}
 */
const tryGit = (run, cwd, args) => {
  try {
    return run("git", args, { cwd, capture: true });
  } catch {
    return undefined;
  }
};

/** main, as the checkout fetched it. */
const MAIN = "refs/remotes/origin/main";

/**
 * Stops when the checkout doesn't have main: every "is it on main" answer would then be no, and
 * a deploy would take the run's own content for live content it can't see.
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 */
const needMain = (run, cwd) => {
  if (tryGit(run, cwd, ["rev-parse", "--verify", "--quiet", `${MAIN}^{commit}`]) === undefined)
    throw new Error(`The checkout has no ${MAIN}: fetch it in full (fetch-depth: 0)`);
};

/**
 * Whether commit `a` is `b` or one of its ancestors.
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 * @param {string} a A commit.
 * @param {string} b Another.
 */
const isAncestor = (run, cwd, a, b) =>
  tryGit(run, cwd, ["merge-base", "--is-ancestor", a, b]) !== undefined;

/** How many times a check or a note tries GitHub or a page, and how long it waits between tries, in ms. */
const TRIES = 5;
const WAIT_MS = 5_000;

/**
 * Tries something up to TRIES times, waiting between tries, until it gives an answer `done`
 * accepts. Gives the last answer; a try that throws is tried again, and the last one's error is
 * thrown, unless `final` says the error can't change (a refused token, a missing page).
 *
 * @template T
 * @param {() => Promise<T>} attempt One try.
 * @param {{ wait?: number, done?: (answer: T) => boolean, final?: (error: unknown) => boolean }}
 *   [options] The wait between tries, which answer ends them (any, unless given), and which error
 *   ends them at once.
 * @returns {Promise<T>}
 */
const retry = async (attempt, { wait = WAIT_MS, done = () => true, final } = {}) => {
  for (let i = 1; ; i++) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one try at a time
      const answer = await attempt();
      if (done(answer) || i === TRIES) return answer;
    } catch (error) {
      if (i === TRIES || final?.(error)) throw error;
    }
    // oxlint-disable-next-line no-await-in-loop -- a wait between tries
    await new Promise((next) => setTimeout(next, wait));
  }
};

/** Production's GitHub environment, whose deploys say what is live. */
export const PRODUCTION = "cloudflare-production";

/**
 * The note a deploy that put content live leaves on its GitHub deployment, as a status's
 * description: the content commit the site was built with. A deploy whose content waits, or that
 * built nothing, leaves none, so its own commit never counts as live. The media app's clean-up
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
export const notedContent = (description) =>
  /^Live content ([0-9a-f]{40})$/.exec(typeof description === "string" ? description : "")?.[1];

/** How many of production's deploys are read, newest first, to find the one live now: one page. */
export const MAX_DEPLOYS = 100;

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
 *   keep?: (sha: string) => boolean }} [options] The fetch to use, the token (deployments read),
 *   the repository, the wait between tries, and which noted commit ends the search (any, unless
 *   given).
 * @returns {Promise<string[]>}
 */
export const deployedShas = async ({
  get = fetch,
  token = process.env.GITHUB_TOKEN ?? "",
  repo = process.env.GITHUB_REPOSITORY ?? "markurtz/markurtz",
  wait = WAIT_MS,
  keep = () => true,
} = {}) => {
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
 * The content files that differ between two commits, or the ones `to` itself changed when `from`
 * is unknown.
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 * @param {string | undefined} from The content live now.
 * @param {string} to The content to deploy.
 * @returns {string[]}
 */
export const changedContent = (run, cwd, from, to) =>
  (tryGit(run, cwd, ["diff", "--name-only", from ?? `${to}^`, to, "--", ...CONTENT_PATHS]) ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * Replaces a release worktree's content with a commit's: content.mjs's folders, as that commit
 * has them (a folder it lacks is left empty).
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout, which has the commit.
 * @param {string} release The release's worktree.
 * @param {string} commit The content's commit.
 */
export const overlayContent = (run, cwd, release, commit) => {
  for (const dir of CONTENT_PATHS) rmSync(join(release, dir), { recursive: true, force: true });
  const present = run("git", ["ls-tree", "--name-only", commit, "--", ...CONTENT_PATHS], {
    cwd,
    capture: true,
  })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!present.length) return;
  const archive = join(dirname(release), "content.tar");
  run("git", ["archive", "--format=tar", "-o", archive, commit, "--", ...present], { cwd });
  run("tar", ["-xf", archive, "-C", release], { cwd });
  rmSync(archive, { force: true });
};

/** Every content file in a folder, from the repository's root there. */
const contentFiles = (/** @type {string} */ root) =>
  CONTENT_PATHS.flatMap((dir) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => relative(root, join(entry.parentPath, entry.name)))
      : [],
  );

/** At most this many changed pages are checked live after a deploy. */
export const MAX_PAGES = 20;

/** The files a page folder holds, by name without their endings: each names the folder's page. */
const PAGE_FILES = new Set(["index", "page", "media", "body", "recipe", "guide"]);

/**
 * The built pages a content change shows on: each page whose folder is named after a changed
 * file, or after the page folder a page's own file is in (its `page.yaml`, `media.yaml`,
 * `recipe.cook` or `guide.cook`; a hosted post's folder without its `yyyy-mm-` start), with its
 * title, so the live check can ask for each. A file that no longer exists shows on none.
 * It is a spot check, by folder name alone: a common name can match unrelated pages too, and a
 * change that names no page (Home's media record, a shared list) matches none, so the
 * home page is always checked as well.
 *
 * @param {string} dist The build.
 * @param {readonly string[]} files The changed content files, from the repository's root.
 * @param {(file: string) => boolean} [exists] Whether a file still exists.
 * @returns {{ path: string, title: string }[]}
 */
export const changedPages = (dist, files, exists = () => true) => {
  const names = new Set(
    files.filter(exists).map((file) => {
      const name = basename(file).replace(/\.[^.]+$/, "");
      return PAGE_FILES.has(name) ? basename(dirname(file)).replace(/^\d{4}-\d{2}-/, "") : name;
    }),
  );
  if (!names.size || !existsSync(dist)) return [];
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === "index.html")
    .map((entry) => relative(dist, entry.parentPath))
    .filter((dir) => dir && names.has(basename(dir)))
    .toSorted()
    .slice(0, MAX_PAGES)
    .map((dir) => {
      const html = readFileSync(join(dist, dir, "index.html"), "utf8");
      return {
        path: `/${dir.split(sep).join("/")}/`,
        title: /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "",
      };
    });
};

/** What a production build found: why its content waits, when it does. */
/**
 * @typedef {{ reason: "held", tag: string, commit: string, marks: string[], files: string[] }
 *   | { reason: "build", tag: string, commit: string, files: string[] }} Waiting
 */

/**
 * What buildRoot built.
 *
 * @typedef {object} Root
 * @property {string} root The code's release tag.
 * @property {boolean} site Whether the site is to be deployed.
 * @property {boolean} fresh Whether the site is to be deployed with the run's own content.
 * @property {string} [content] The commit whose content the build has, or, when nothing is
 *   deployed, the one that waits.
 * @property {Waiting | undefined} [waiting] Why the run's content waits, when it does; the site may still
 *   deploy, with the live content.
 * @property {{ path: string, title: string }[]} pages The pages whose content changed.
 */

/**
 * Builds the production site into the checkout's own build folder: the newest release's code,
 * with content from main (content.mjs's folders). Only the repo's tools and the site are set up
 * and built: the media app's and infra's tools are never needed to deploy.
 *
 * The content is the run's own commit's, or what is live when that is newer, so a deploy never
 * takes content back; with `contentOnly` (a content merge's deploy) a run whose content is
 * older than what is live builds nothing. A run on a release branch, off main, and a paused one
 * (CONTENT_DEPLOYS off) keep what is live. The content must have no held facts and build with
 * the release's code; when it doesn't, it waits, and `waiting` says why. Then the content live
 * now is built with the same code: outside a content merge's deploy, that build goes live, so a
 * release's code and its client Worker still go out together; and a build that fails with the
 * live content too fails for the code or the tools, not the content, so it throws (a rerun
 * tries again), as does a failed build with no other live content to try.
 *
 * @param {{ run?: typeof sh, cwd?: string, tmp?: string, move?: typeof moveFolder,
 *   live?: string | undefined, contentOnly?: boolean, paused?: boolean, place?: boolean }} [options] How
 *   commands run (a test passes a fake), the checkout, a scratch folder for the release's worktree
 *   (the system's temp folder when RUNNER_TEMP is unset), how the build is moved, the content live
 *   now, whether this deploys a content merge, whether content deploys are paused, and whether
 *   the build goes in the checkout's build folder (a pull request's try only builds).
 * @returns {Root}
 */
export const buildRoot = ({
  run = sh,
  cwd = process.cwd(),
  tmp = process.env.RUNNER_TEMP || tmpdir(),
  move = moveFolder,
  live,
  contentOnly = false,
  paused = false,
  place = true,
} = {}) => {
  const tag = newestRelease(
    run("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd, capture: true }),
  );
  if (!tag)
    throw new Error("The checkout has no release tag: fetch it with its tags (fetch-depth: 0)");
  needMain(run, cwd);
  const own = run("git", ["rev-parse", "HEAD"], { cwd, capture: true }).trim();
  const behind = live !== undefined && live !== own && isAncestor(run, cwd, own, live);
  // A code-only merge queued behind a content merge's deploy finds its content already live.
  const same =
    live !== undefined && (live === own || changedContent(run, cwd, live, own).length === 0);
  if (contentOnly && (paused || same || behind)) {
    const why = paused
      ? "content deploys are paused (CONTENT_DEPLOYS)"
      : behind || live === own
        ? `${live?.slice(0, 7)} is live, newer than or the same as ${own.slice(0, 7)}`
        : `${own.slice(0, 7)} changes no content since the live ${live?.slice(0, 7)}`;
    console.log(`::notice::Nothing to deploy: ${why}`);
    addSummary([`- root: skipped, ${why}`]);
    return { root: tag, site: false, fresh: false, pages: [] };
  }
  const offMain = !isAncestor(run, cwd, own, MAIN);
  // A paused deploy and one off main keep what is live, so with nothing known to be live there is
  // nothing they may deploy: the run's own content is the one thing they must not put live.
  if (live === undefined && (paused || offMain) && place)
    throw new Error(
      `What is live can't be told, and ${paused ? "content deploys are paused (CONTENT_DEPLOYS)" : `${own.slice(0, 7)} is not on main`}: the run's own content may not go live`,
    );
  const content = live !== undefined && (paused || behind || offMain) ? live : own;
  console.log(`The root holds ${tag}'s code with ${content.slice(0, 7)}'s content.`);
  const release = join(tmp, "release");
  // An earlier run's worktree in the same scratch folder would stop this one.
  const drop = () => {
    tryGit(run, cwd, ["worktree", "remove", "--force", release]);
    rmSync(release, { recursive: true, force: true });
    tryGit(run, cwd, ["worktree", "prune"]);
  };
  if (existsSync(release)) drop();
  run("git", ["worktree", "add", "--detach", release, tag], { cwd });
  /** @returns {Root} */
  const build = () => {
    for (const args of [
      ["trust", "--yes"],
      ["run", "setup", "--block", "repo", "--block", "web"],
    ])
      run("mise", args, { cwd: release });
    let tries = 0;
    /**
     * Builds the release's code with a commit's content: why it waits, or undefined once built. A
     * second try starts from no build and no cache, so nothing the first left behind reaches it.
     *
     * @param {string} commit The content's commit.
     * @returns {{ reason: "held", marks: string[] } | { reason: "build", error: unknown } | undefined}
     */
    const attempt = (commit) => {
      if (tries++)
        for (const dir of BUILD_LEFTOVERS)
          rmSync(join(release, dir), { recursive: true, force: true });
      overlayContent(run, cwd, release, commit);
      const marks = heldIn(contentFiles(release), release);
      if (marks.length) return { reason: "held", marks };
      try {
        run("mise", ["run", "build", "--block", "web"], { cwd: release });
        return undefined;
      } catch (error) {
        return { reason: "build", error };
      }
    };
    const files = changedContent(run, cwd, live, content);
    const summary = [`- root: ${tag}'s code, ${content.slice(0, 7)}'s content`];
    const failed = attempt(content);
    /** @type {Waiting | undefined} */
    const waiting =
      failed?.reason === "held"
        ? { reason: "held", tag, commit: content, marks: failed.marks, files }
        : failed && { reason: "build", tag, commit: content, files };
    // The content live now, built again with this code: it tells a build that fails for the
    // content from one that fails for the code or the tools, and, outside a content merge's deploy,
    // it puts the new code live while the newer content waits.
    const fallback = live !== undefined && live !== content && place ? live : undefined;
    let built = waiting ? undefined : content;
    if (waiting) {
      const why =
        waiting.reason === "held"
          ? `${counted(waiting.marks.length, "held fact")} in content`
          : `the content doesn't build with ${tag}'s code`;
      const tryLive = fallback && (waiting.reason === "build" || !contentOnly);
      const again = tryLive ? attempt(fallback) : undefined;
      if (failed?.reason === "build" && place && (!tryLive || again)) {
        const cause = tryLive
          ? `neither ${content.slice(0, 7)}'s content nor the live ${fallback?.slice(0, 7)}'s builds with ${tag}'s code`
          : `${content.slice(0, 7)}'s content doesn't build with ${tag}'s code, and there is no other live content to tell why`;
        throw new Error(`The build fails, most likely in the code or the tools: ${cause}`, {
          cause: failed.error,
        });
      }
      // A release or a redeploy whose code can't go live with the live content either has put
      // nothing live: that is a failure to see, never content that only waits.
      if (failed?.reason === "held" && place && tryLive && again) {
        const cause =
          again.reason === "build"
            ? `the live ${fallback?.slice(0, 7)}'s content doesn't build with ${tag}'s code`
            : `the live ${fallback?.slice(0, 7)}'s content has ${counted(again.marks.length, "held fact")} by ${tag}'s check`;
        throw new Error(
          `${tag}'s code can't go live: ${content.slice(0, 7)}'s content waits (${why}), and ${cause}`,
          again.reason === "build" ? { cause: again.error } : undefined,
        );
      }
      console.log(`::notice::The content waits, and markurtz.com keeps its content: ${why}`);
      summary.push(`- waiting: ${why}`);
      if (tryLive && !again && !contentOnly) {
        console.log(`The live ${fallback?.slice(0, 7)}'s content goes live with ${tag}'s code.`);
        summary.push(`- root: ${tag}'s code, the live ${fallback?.slice(0, 7)}'s content`);
        built = fallback;
      }
    }
    if (!built) {
      addSummary(summary);
      return { root: tag, site: false, fresh: false, content, waiting, pages: [] };
    }
    if (!place) return { root: tag, site: true, fresh: built === own, content, pages: [] };
    move(join(release, WEB_DIST), join(cwd, WEB_DIST));
    // The site's Worker config is the release's too, so an unreleased change to it on main never
    // reaches markurtz.com. Its assets folder is relative to it, where the build now is.
    const config = join(release, SITE_CONFIG);
    if (existsSync(config)) cpSync(config, join(cwd, SITE_CONFIG));
    const pages =
      built === content
        ? changedPages(join(cwd, WEB_DIST), files, (file) => existsSync(join(release, file)))
        : [];
    addSummary([...summary, ...pages.map((p) => `- changed page: ${p.path}`)]);
    return {
      root: tag,
      site: true,
      fresh: built === own,
      content: built,
      ...(waiting && { waiting }),
      pages,
    };
  };
  try {
    return build();
  } finally {
    // A build that is not placed is only a try: nothing of it is kept.
    if (!place) drop();
  }
};

/**
 * Whether a content merge has anything for production: its content differs from what is live,
 * and isn't older. With no live content known, whether the commit itself changed content.
 *
 * @param {{ run?: typeof sh, cwd?: string, live?: string | undefined }} [options] How commands run, the
 *   checkout (at the merge), and the content live now.
 * @returns {{ deploy: boolean, files: string[] }}
 */
export const contentChange = ({ run = sh, cwd = process.cwd(), live } = {}) => {
  const own = run("git", ["rev-parse", "HEAD"], { cwd, capture: true }).trim();
  if (live === own || (live !== undefined && isAncestor(run, cwd, own, live)))
    return { deploy: false, files: [] };
  const files = changedContent(run, cwd, live, own);
  return { deploy: files.length > 0, files };
};

/**
 * Builds the newest release's code with this checkout's content, as a merge would deploy it,
 * for a pull request's report: whether the content goes live on merge, or waits for a release
 * (held facts, or content the released code can't build). Its build is thrown away.
 *
 * @param {{ run?: typeof sh, cwd?: string, tmp?: string }} [options] How commands run, the
 *   checkout and a scratch folder.
 * @returns {{ live: boolean, why: string }}
 */
export const tryContent = ({
  run = sh,
  cwd = process.cwd(),
  tmp = process.env.RUNNER_TEMP || tmpdir(),
} = {}) => {
  const root = buildRoot({ run, cwd, tmp, place: false });
  const why = !root.waiting
    ? `goes live on merge with ${root.root}'s code`
    : root.waiting.reason === "held"
      ? `waits: ${counted(root.waiting.marks.length, "held fact")} in content`
      : `waits for a release, or the build itself is broken: it doesn't build with ${root.root}'s code (the run's log has the error)`;
  return { live: !root.waiting, why };
};

/**
 * Fetches a page, trying again while it fails, as a deploy takes a moment to reach every edge.
 *
 * @param {string} url The page.
 * @param {RequestInit} init The request.
 * @param {(status: number) => boolean} ok Whether the answer is the one wanted.
 * @param {{ get?: typeof fetch, wait?: number }} [options] The fetch to use and the wait.
 * @returns {Promise<number>} The last status.
 */
const tryPage = (url, init, ok, { get = fetch, wait } = {}) =>
  retry(
    () =>
      get(url, init).then(
        (r) => r.status,
        () => 0,
      ),
    { ...(wait !== undefined && { wait }), done: ok },
  );

/**
 * Whether a page answers 200 with its title, trying again while it doesn't. A page built with no
 * title is only asked to answer.
 *
 * @param {string} url The page.
 * @param {string} title Its title, as its <title> holds it, or "".
 * @param {{ get?: typeof fetch, wait?: number }} [options] The fetch to use and the wait.
 * @returns {Promise<string>} What was wrong at the last try, or "".
 */
const tryTitled = (url, title, { get = fetch, wait } = {}) =>
  retry(
    () =>
      get(url).then(
        async (r) =>
          r.status !== 200
            ? `answered ${r.status}, not 200`
            : !title || (await r.text()).includes(`<title>${title}</title>`)
              ? ""
              : `doesn't show its title, ${title}`,
        () => "answered 0, not 200",
      ),
    { ...(wait !== undefined && { wait }), done: (wrong) => !wrong },
  );

/**
 * Checks what was deployed: the home page answers, each changed page answers with its title, and
 * with `client` the client page loads and the Worker refuses a made-up link with 403. Gives one
 * line per problem.
 *
 * @param {string} origin Such as https://dev.markurtz.com.
 * @param {{ site?: boolean, client?: boolean, pages?: { path: string, title: string }[] }} parts
 *   What was deployed, and the pages whose content changed.
 * @param {{ get?: typeof fetch, wait?: number }} [options] The fetch to use (a test's fake) and
 *   the wait.
 * @returns {Promise<string[]>}
 */
export const checkLive = async (
  origin,
  { site = false, client = false, pages = [] },
  options = {},
) => {
  const problems = [];
  const page = async (/** @type {string} */ path) => {
    const status = await tryPage(`${origin}${path}`, {}, (s) => s === 200, options);
    if (status !== 200) problems.push(`${origin}${path} answered ${status}, not 200`);
  };
  if (site) await page("/");
  if (site)
    for (const { path, title } of pages) {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time, each with its tries
      const wrong = await tryTitled(`${origin}${path}`, title, options);
      if (wrong) problems.push(`${origin}${path} ${wrong}`);
    }
  if (client) {
    await page(CLIENT_PAGE);
    const init = { method: "POST", headers: { authorization: "Bearer not-a-real-link" } };
    const status = await tryPage(`${origin}/clients/api/session`, init, (s) => s === 403, options);
    if (status !== 403)
      problems.push(`the client Worker answered a made-up link with ${status}, not 403`);
  }
  return problems;
};

/** The title of the one open issue that says content is waiting. */
export const WAITING_TITLE = "Content waiting on a release";

/**
 * The waiting issue's text.
 *
 * @param {Waiting} waiting Why the content waits.
 * @param {string} runUrl The deploy's run.
 */
export const waitingBody = (waiting, runUrl) => {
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

/**
 * Writes step outputs, one `<name>=<value>` line each, when the run has an output file.
 *
 * @param {Record<string, string>} outputs The outputs.
 */
const output = (outputs) => {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(outputs)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(""),
  );
};

/**
 * The content live now, from the notes on production's deploys: the newest noted commit on main.
 * Before any deploy on main has noted its content, production served the newest release with its
 * own content, so that release's commit is what is live. Throws when production's deploys can't
 * be read.
 *
 * @param {Parameters<typeof buildRoot>[0] & { deploys?: typeof deployedShas }} options
 * @returns {Promise<string | undefined>}
 */
const lookUpLive = async (options) => {
  const run = options.run ?? sh;
  const cwd = options.cwd ?? process.cwd();
  needMain(run, cwd);
  const keep = (/** @type {string} */ sha) => isAncestor(run, cwd, sha, MAIN);
  const shas = await (options.deploys ?? deployedShas)({ keep });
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
const readLive = async (options) => {
  try {
    return { live: await lookUpLive(options) };
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
};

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
 *   live (noteLive), which the next deploys and the media app's clean-up read.
 * - `try` builds the newest release with this checkout's content, for a pull request: the
 *   outputs `live` (true or false) and `why`. It never fails for the content.
 * - `check <origin> [--site] [--client]` checks what was deployed there, and with PAGES (the
 *   `pages` output) each changed page.
 *
 * @param {string[]} argv The arguments after the script.
 * @param {Parameters<typeof buildRoot>[0] & Parameters<typeof checkLive>[2] &
 *   Parameters<typeof noteLive>[1] & { deploys?: typeof deployedShas }} [options] Passed to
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
    output({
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
    output({ deploy: String(change.deploy) });
    return 0;
  }
  if (argv[0] === "try") {
    const result = tryContent(options);
    console.log(`The content ${result.why}.`);
    addSummary([`- content: ${result.why}`]);
    output({ live: String(result.live), why: result.why });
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
