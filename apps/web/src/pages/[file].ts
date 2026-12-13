// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// _headers and _redirects, written at build time. Astro skips page files whose names start with "_", so the
// name comes from a parameter.
import type { APIRoute, GetStaticPaths } from "astro";
import { headers, redirects } from "../lib/machine";

const FILES: Record<string, () => string> = { _headers: headers, _redirects: redirects };

export const getStaticPaths = (() =>
  Object.keys(FILES).map((file) => ({ params: { file } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response((FILES[params.file as string] as () => string)(), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
