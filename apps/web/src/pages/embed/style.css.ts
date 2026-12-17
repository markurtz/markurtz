// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The embed pages' stylesheet, written at build time from the tokens (lib/layout's EMBED_STYLE).
import type { APIRoute } from "astro";
import { EMBED_STYLE } from "../../lib/layout";

export const GET: APIRoute = () =>
  new Response(EMBED_STYLE, { headers: { "content-type": "text/css; charset=utf-8" } });
