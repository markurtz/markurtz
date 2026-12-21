// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The country outlines the client portal's map draws (src/assets/map/countries.json), as a file of
// their own: the portal asks for them only when a gallery's map opens.
import type { APIRoute } from "astro";
import outlines from "../../../assets/map/countries.json";

export const GET: APIRoute = () =>
  new Response(JSON.stringify(outlines), { headers: { "content-type": "application/json" } });
