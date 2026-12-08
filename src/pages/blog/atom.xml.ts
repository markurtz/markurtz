// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// blog/atom.xml, written at build time (N-152).
import type { APIRoute } from "astro";
import { atom } from "../../lib/machine";

export const GET: APIRoute = () =>
  new Response(atom(), { headers: { "content-type": "application/atom+xml; charset=utf-8" } });
