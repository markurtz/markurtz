// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One link-preview image per photo or film page, cropped at build time.
import type { APIRoute, GetStaticPaths } from "astro";
import { MEDIA_CHECK } from "../../../lib/config";
import { flatKey } from "@markurtz/media-contract/files";
import { checkMedia, ogImage, ogKeys } from "../../../lib/og";

// The deploy build, and CI's (MEDIA_CHECK=1), check every real file is on the media host first.
export const getStaticPaths = (async () => {
  if (MEDIA_CHECK) await checkMedia({ strict: true });
  // A key's folders become dashes in the file name: studio/albums/antarctica/01 is studio-albums-antarctica-01.jpg.
  return ogKeys().map((key) => ({ params: { key: flatKey(key) }, props: { key } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await ogImage(String(props["key"]))), {
    headers: { "content-type": "image/jpeg" },
  });
