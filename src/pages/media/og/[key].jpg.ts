// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One link-preview image per photo or film page (N-145), cropped at build time.
import type { APIRoute, GetStaticPaths } from "astro";
import { DEPLOY_BUILD } from "../../../lib/config";
import { flatKey } from "../../../lib/media-files";
import { checkMedia, ogImage, ogKeys } from "../../../lib/og";

// The deploy build checks every real photo and film is on the media host first (media plan N-024).
export const getStaticPaths = (async () => {
  if (DEPLOY_BUILD) await checkMedia({ strict: true });
  // A key's folders become dashes in the file name: studio/antarctica/01 is studio-antarctica-01.jpg.
  return ogKeys().map((key) => ({ params: { key: flatKey(key) }, props: { key } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await ogImage(String(props["key"]))), {
    headers: { "content-type": "image/jpeg" },
  });
