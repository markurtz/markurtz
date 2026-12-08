// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// sitemap.xml, written at build time (N-152).
import type { APIRoute } from "astro";
import { sitemap } from "../lib/machine";

export const GET: APIRoute = () =>
  new Response(sitemap(), { headers: { "content-type": "application/xml; charset=utf-8" } });
