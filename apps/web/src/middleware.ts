// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs on every page the build writes (and the dev server serves): the footer's license line names
 * what the page holds, once the page is whole. On the dev server, a page whose content has a
 * problem answers with it, naming the file, while every other page draws as usual.
 *
 * @module
 */

import { defineMiddleware } from "astro:middleware";
import { issueAt } from "./lib/content/dev-issues";
import { withLicenses } from "./lib/licenses";

/** The dev server's answer for a page whose content has a problem: the problem, naming its file. */
const problemPage = (issue: Error): Response => {
  const text = issue.message.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Content problem</title><pre>${text}</pre></html>`,
    { status: 500, headers: { "content-type": "text/html; charset=utf-8" } },
  );
};

export const onRequest = defineMiddleware(async ({ url }, next) => {
  const issue = import.meta.env.DEV ? issueAt(url.pathname) : undefined;
  if (issue) return problemPage(issue);
  const res = await next();
  if (!res.headers.get("content-type")?.startsWith("text/html")) return res;
  return new Response(withLicenses(await res.text()), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
});
