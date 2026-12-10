// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One link-preview image per photo or film page (N-145), cropped at build time.
import type { APIRoute, GetStaticPaths } from "astro";
import { DEPLOY_BUILD } from "../../../lib/config";
import { checkMedia, ogImage, ogKeys } from "../../../lib/og";

// The deploy build checks every real photo and film is on the media host first (media plan N-024).
export const getStaticPaths = (async () => {
  if (DEPLOY_BUILD) await checkMedia({ strict: true });
  return ogKeys().map((key) => ({ params: { key } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) =>
  new Response(new Uint8Array(await ogImage(params["key"] ?? "")), {
    headers: { "content-type": "image/jpeg" },
  });
