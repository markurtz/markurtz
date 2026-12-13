// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// _headers, written at build time. Astro skips page files whose names start with "_", so the
// name comes from a parameter.
import type { APIRoute, GetStaticPaths } from "astro";
import { headers } from "../lib/machine";

export const getStaticPaths = (() => [{ params: { file: "_headers" } }]) satisfies GetStaticPaths;

export const GET: APIRoute = () =>
  new Response(headers(), { headers: { "content-type": "text/plain; charset=utf-8" } });
