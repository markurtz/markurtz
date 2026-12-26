// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs on every page the build writes (and the dev server serves): the footer's license line names
 * what the page holds, once the page is whole. On the dev server, a page whose content has a
 * problem answers with it, naming the file, while every other page draws as usual. The page's
 * length changes with its footer line, so the header that states it is dropped; a build keeps no
 * headers, so that matters only on the dev server.
 *
 * @module
 */

import { defineMiddleware } from "astro:middleware";
import { PROBLEM_ROUTE } from "./integrations/problem-page";
import { issueAt } from "./lib/content/dev-issues";
import { DEV_SERVER } from "./lib/env";
import { withLicenses } from "./lib/licenses";

export const onRequest = defineMiddleware(async ({ url, locals }, next) => {
  const issue = DEV_SERVER ? issueAt(url.pathname) : undefined;
  if (issue) locals.contentProblem = issue;
  // The problem page is drawn at the page's own address, as any page is, so the dev server's
  // scripts and toolbar load on it too.
  const res = await (issue ? next(`${PROBLEM_ROUTE}/`) : next());
  // A problem page has no footer line to fill.
  if (issue || !res.headers.get("content-type")?.startsWith("text/html")) return res;
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  return new Response(withLicenses(await res.text()), {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
});
