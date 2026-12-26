// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The web app manifest, written at build time so its colors come from the tokens.
import type { APIRoute } from "astro";
import { dark, palette } from "@markurtz/tokens";
import { siteConfig } from "../site.config";

/** The manifest: the dark page behind the app's splash, and navy for its frame. */
export const manifest = {
  name: siteConfig.name,
  short_name: "markurtz",
  background_color: dark.bg,
  theme_color: palette["navy-900"],
  display: "browser",
  icons: [
    {
      src: "icons/app-icon.svg",
      sizes: "any",
      type: "image/svg+xml",
    },
    {
      src: "icons/app-icon-maskable.svg",
      sizes: "any",
      type: "image/svg+xml",
      purpose: "maskable",
    },
    {
      src: "icons/icon-192.png",
      sizes: "192x192",
      type: "image/png",
    },
    {
      src: "icons/icon-512.png",
      sizes: "512x512",
      type: "image/png",
    },
    {
      src: "icons/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify(manifest, null, 2)}\n`, {
    headers: { "content-type": "application/manifest+json; charset=utf-8" },
  });
