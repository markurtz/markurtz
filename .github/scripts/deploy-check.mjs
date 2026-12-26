// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The check of what a deploy just put out, for the production deploy (deploy.mjs): the home page,
 * each page whose content changed, the client page and the Worker's refusal of a made-up link.
 *
 * @module
 */

import { retry } from "./deploy-run.mjs";

/** The client page, in every build. */
const CLIENT_PAGE = "/studio/clients/";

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
