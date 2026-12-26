// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the parts of the production deploy share (deploy.mjs): running a command, the questions
 * they ask git about main and the releases, and trying GitHub or a page more than once.
 *
 * @module
 */

import { execFileSync } from "node:child_process";

/**
 * A count with its word, as a summary says it: "1 file", "2 files".
 *
 * @param {number} n
 * @param {string} word
 */
export const counted = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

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
 * Runs git in a checkout, giving its output, or undefined when it fails (an unknown commit, a
 * commit that isn't an ancestor).
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 * @param {string[]} args git's arguments.
 * @returns {string | undefined}
 */
export const tryGit = (run, cwd, args) => {
  try {
    return run("git", args, { cwd, capture: true });
  } catch {
    return undefined;
  }
};

/** main, as the checkout fetched it. */
export const MAIN = "refs/remotes/origin/main";

/**
 * Stops when the checkout doesn't have main: every "is it on main" answer would then be no, and
 * a deploy would take the run's own content for live content it can't see.
 *
 * @param {typeof sh} run How commands run.
 * @param {string} cwd The checkout.
 */
export const needMain = (run, cwd) => {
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
export const isAncestor = (run, cwd, a, b) =>
  tryGit(run, cwd, ["merge-base", "--is-ancestor", a, b]) !== undefined;

/** How many times a check or a note tries GitHub or a page, and how long it waits between tries, in ms. */
const TRIES = 5;
export const WAIT_MS = 5_000;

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
export const retry = async (attempt, { wait = WAIT_MS, done = () => true, final } = {}) => {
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
