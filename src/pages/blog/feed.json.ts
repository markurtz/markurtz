// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// blog/feed.json, written at build time.
import type { APIRoute } from "astro";
import { jsonFeed } from "../../lib/machine";

export const GET: APIRoute = () =>
  new Response(jsonFeed(), { headers: { "content-type": "application/feed+json; charset=utf-8" } });
