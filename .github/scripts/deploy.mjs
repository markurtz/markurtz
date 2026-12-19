// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The production site's build, which workers.yml deploys to markurtz.com: the newest release's,
 * built in its own worktree with its own Worker config, or main's while there is no release. A release and main may lay the
 * site out differently: the site's build is in out/ at the root up to v0.2.0, and in
 * apps/web/dist/ once the site lives in apps/web/, so each checkout's build is looked for where
 * its own layout puts it, and the release's lands where main's own layout puts it.
 *
 * `check` opens what workers.yml just deployed: the home page, and with --client the client
 * page (wherever the deployed build puts it) and the Worker's refusal of a made-up link.
 *
 * Usage: node .github/scripts/deploy.mjs root
 *        node .github/scripts/deploy.mjs check <origin> [--site[=true|false]] [--client[=true|false]]
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { addSummary } from "./summary.mjs";

/** The site's build folder in the old layout and in apps/web/. */
export const OUT = "out";
export const WEB_DIST = "apps/web/dist";

/** The site's Worker config, which workers.yml deploys the site with. */
export const SITE_CONFIG = "apps/web/wrangler.jsonc";

/**
 * Where a checkout's site build goes: apps/web/dist/ once the site lives in apps/web/, else out/.
 *
 * @param {string} root The checkout.
 */
export const siteBuild = (root) =>
  existsSync(join(root, "apps", "web", "package.json")) ? WEB_DIST : OUT;

/**
 * The newest release tag, skipping prereleases (a `-` in the version), or undefined.
 *
 * @param {string} tags `git tag --list 'v*' --sort=-v:refname`, newest first.
 */
export const newestRelease = (tags) =>
  tags
    .split("\n")
    .map((tag) => tag.trim())
    .find((tag) => tag && !tag.includes("-"));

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
 * Builds the site's root into the checkout's own build folder. Only the repo's tools and the site
 * are set up and built: the media app's and infra's tools are never needed to deploy.
 *
 * @param {{ run?: typeof sh, cwd?: string, tmp?: string, move?: typeof moveFolder }} [options] How
 *   commands run (a test passes a fake), the checkout, a scratch folder for the release's worktree
 *   (the system's temp folder when RUNNER_TEMP is unset), and how the build is moved.
 * @returns {string} What the root holds: a tag, or "main".
 */
export const buildRoot = ({
  run = sh,
  cwd = process.cwd(),
  tmp = process.env.RUNNER_TEMP || tmpdir(),
  move = moveFolder,
} = {}) => {
  const tag = newestRelease(
    run("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd, capture: true }),
  );
  if (tag) {
    console.log(`The root holds ${tag}.`);
    const release = join(tmp, "release");
    run("git", ["worktree", "add", "--detach", release, tag], { cwd });
    for (const args of [
      ["trust", "--yes"],
      ["run", "setup", "--block", "repo", "--block", "web"],
      ["run", "build", "--block", "web"],
    ])
      run("mise", args, { cwd: release });
    move(join(release, siteBuild(release)), join(cwd, siteBuild(cwd)));
    // The site's Worker config is the release's too, so an unreleased change to it on main never
    // reaches markurtz.com. Its assets folder is relative to it, where the build now is.
    const config = join(release, SITE_CONFIG);
    if (existsSync(config)) cpSync(config, join(cwd, SITE_CONFIG));
  } else {
    console.log("No release yet: the root holds main's build.");
    run("mise", ["run", "build", "--block", "web"], { cwd });
  }
  const head = run("git", ["rev-parse", "--short", "HEAD"], { cwd, capture: true }).trim();
  addSummary([`- root: ${tag ?? `main (${head})`}`]);
  return tag ?? "main";
};

/** How many times a check tries a page, and how long it waits between tries, in ms. */
const TRIES = 5;
const WAIT_MS = 5_000;

/**
 * Fetches a page, trying again while it fails, as a deploy takes a moment to reach every edge.
 *
 * @param {string} url The page.
 * @param {RequestInit} init The request.
 * @param {(status: number) => boolean} ok Whether the answer is the one wanted.
 * @param {{ get?: typeof fetch, wait?: number }} [options] The fetch to use and the wait.
 * @returns {Promise<number>} The last status.
 */
const tryPage = async (url, init, ok, { get = fetch, wait = WAIT_MS } = {}) => {
  let status = 0;
  for (let i = 0; i < TRIES; i++) {
    // oxlint-disable-next-line no-await-in-loop -- a wait between tries, one at a time
    if (i) await new Promise((done) => setTimeout(done, wait));
    // oxlint-disable-next-line no-await-in-loop -- one try at a time, until one answers
    status = await get(url, init).then(
      (r) => r.status,
      () => 0,
    );
    if (ok(status)) return status;
  }
  return status;
};

/**
 * The client page's address in the build just deployed: under Studio from 0.3.0, at the root
 * before. Production deploys the newest release, so it keeps the old address until a release has
 * the new one.
 *
 * @param {string} cwd The checkout, whose site build folder holds what was deployed.
 * @returns {string}
 */
export const clientPage = (cwd) =>
  existsSync(join(cwd, siteBuild(cwd), "studio", "clients", "index.html"))
    ? "/studio/clients/"
    : "/clients/";

/**
 * Checks what was deployed: the home page answers, and with `client` the client page loads and the
 * Worker refuses a made-up link with 403. Gives one line per problem.
 *
 * @param {string} origin Such as https://dev.markurtz.com.
 * @param {{ site?: boolean, client?: boolean }} parts What was deployed.
 * @param {{ get?: typeof fetch, wait?: number, cwd?: string }} [options] The fetch to use (a
 *   test's fake), the wait, and the checkout holding the build that was deployed.
 * @returns {Promise<string[]>}
 */
export const checkLive = async (origin, { site = false, client = false }, options = {}) => {
  const problems = [];
  const page = async (path) => {
    const status = await tryPage(`${origin}${path}`, {}, (s) => s === 200, options);
    if (status !== 200) problems.push(`${origin}${path} answered ${status}, not 200`);
  };
  if (site) await page("/");
  if (client) {
    await page(clientPage(options.cwd ?? process.cwd()));
    const init = { method: "POST", headers: { authorization: "Bearer not-a-real-link" } };
    const status = await tryPage(`${origin}/clients/api/session`, init, (s) => s === 403, options);
    if (status !== 403)
      problems.push(`the client Worker answered a made-up link with ${status}, not 403`);
  }
  return problems;
};

/**
 * The command line: `root` builds the site's root.
 *
 * @param {string[]} argv The arguments after the script.
 * `check <origin> [--site] [--client]` checks what was deployed there.
 *
 * @param {Parameters<typeof buildRoot>[0] & Parameters<typeof checkLive>[2]} [options] Passed to
 *   buildRoot and checkLive (a test's fakes).
 * @returns {Promise<number>} The exit code.
 */
export const main = async (argv, options) => {
  if (argv[0] === "root") {
    buildRoot(options);
    return 0;
  }
  if (argv[0] === "check" && argv[1]?.startsWith("https://")) {
    const on = (/** @type {string} */ flag) => argv.includes(flag) || argv.includes(`${flag}=true`);
    const parts = { site: on("--site"), client: on("--client") };
    const problems = await checkLive(argv[1].replace(/\/+$/, ""), parts, options);
    for (const problem of problems) console.error(`::error::${problem}`);
    if (!problems.length) console.log(`${argv[1]}: what was deployed answers`);
    return problems.length ? 1 : 0;
  }
  console.error(
    "usage: node .github/scripts/deploy.mjs root | check <https://origin> [--site] [--client]",
  );
  return 2;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.exitCode = await main(process.argv.slice(2));
