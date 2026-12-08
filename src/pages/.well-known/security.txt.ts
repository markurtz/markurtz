// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// .well-known/security.txt, written at build time (N-152).
import type { APIRoute } from "astro";
import { securityTxt } from "../../lib/machine";

export const GET: APIRoute = () =>
  new Response(securityTxt(), { headers: { "content-type": "text/plain; charset=utf-8" } });
