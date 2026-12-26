// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The production site's build, for the production deploy (deploy.mjs): the newest release's code,
 * built in its own worktree with its own Worker config, with main's content (content.mjs) copied
 * in. Content that has held facts, or that the released code can't build, waits, and the site
 * keeps the content it has. Also says whether a content merge changed anything since what is
 * live, and tries a pull request's content on the released code.
 *
 * @module
 */

import {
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
import { CONTENT_PATHS } from "./content.mjs";
import { heldIn } from "./release.mjs";
import { addSummary } from "./summary.mjs";
import { counted, isAncestor, MAIN, needMain, newestRelease, sh, tryGit } from "./deploy-run.mjs";

/** The site's build folder, in every checkout. */
const WEB_DIST = "apps/web/dist";

/** What a site build leaves: its output and Astro's caches. */
const BUILD_LEFTOVERS = [WEB_DIST, "apps/web/.astro", "apps/web/node_modules/.astro"];

/** The site's Worker config, which workers.yml deploys the site with. */
const SITE_CONFIG = "apps/web/wrangler.jsonc";

/**
 * Moves a folder, replacing whatever is at `to`; across file systems (EXDEV), copies it instead.
 *
 * @param {string} from The folder.
 * @param {string} to Where it goes.
 */
const moveFolder = (from, to) => {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EXDEV") throw error;
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    rmSync(from, { recursive: true, force: true });
  }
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
const changedContent = (run, cwd, from, to) =>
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
const overlayContent = (run, cwd, release, commit) => {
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
const MAX_PAGES = 20;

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
 * @param {(file: string) => boolean} exists Whether a file still exists.
 * @returns {{ path: string, title: string }[]}
 */
const changedPages = (dist, files, exists) => {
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
 * and built: the Site manager's and infra's tools are never needed to deploy.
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
 * @param {{ run?: typeof sh, cwd?: string, tmp?: string,
 *   live?: string | undefined, contentOnly?: boolean, paused?: boolean, place?: boolean }} [options] How
 *   commands run (a test passes a fake), the checkout, a scratch folder for the release's worktree
 *   (the system's temp folder when RUNNER_TEMP is unset), the content live
 *   now, whether this deploys a content merge, whether content deploys are paused, and whether
 *   the build goes in the checkout's build folder (a pull request's try only builds).
 * @returns {Root}
 */
export const buildRoot = ({
  run = sh,
  cwd = process.cwd(),
  tmp = process.env.RUNNER_TEMP || tmpdir(),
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
    moveFolder(join(release, WEB_DIST), join(cwd, WEB_DIST));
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
