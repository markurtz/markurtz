// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The icon sprite, served at the address the iconSprite integration gives it. The address changes
// with the content, so a copy can be kept for good.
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
