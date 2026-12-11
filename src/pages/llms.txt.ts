// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// llms.txt, written at build time.
import type { APIRoute } from "astro";
import { llms } from "../lib/machine";

export const GET: APIRoute = () =>
  new Response(llms(), { headers: { "content-type": "text/plain; charset=utf-8" } });
