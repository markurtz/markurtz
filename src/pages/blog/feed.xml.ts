// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// blog/feed.xml, written at build time (N-152).
import type { APIRoute } from "astro";
import { rss } from "../../lib/machine";

export const GET: APIRoute = () =>
  new Response(rss(), { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
