// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs on every page the build writes (and the dev server serves): the footer's license line names
 * what the page holds, once the page is whole.
 *
 * @module
 */

import { defineMiddleware } from "astro:middleware";
import { withLicenses } from "./lib/licenses";

export const onRequest = defineMiddleware(async (_, next) => {
  const res = await next();
  if (!res.headers.get("content-type")?.startsWith("text/html")) return res;
  return new Response(withLicenses(await res.text()), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
});
