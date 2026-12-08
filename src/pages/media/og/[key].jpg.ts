// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One link-preview image per photo or film page (N-145), cropped at build time.
import type { APIRoute, GetStaticPaths } from "astro";
import { ogImage, ogKeys } from "../../../lib/og";

export const getStaticPaths = (() =>
  ogKeys().map((key) => ({ params: { key } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) =>
  new Response(new Uint8Array(await ogImage(params["key"] ?? "")), {
    headers: { "content-type": "image/jpeg" },
  });
