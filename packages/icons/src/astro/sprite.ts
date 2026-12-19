// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The icon sprite, served at the address the iconSprite integration gives it. It is prerendered, so
// these headers reach only `astro dev`; the address changes with the content, and the site's own
// headers file lets a copy of everything in _astro/ be kept for good.
import type { APIRoute } from "astro";
import { sprite } from "../index.ts";

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(sprite(), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
