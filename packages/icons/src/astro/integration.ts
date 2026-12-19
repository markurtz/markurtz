// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The library's Astro integrations: the icon sprite that every page's icons draw from, and the
 * icon gallery at /dev/icons while `astro dev` runs (a build never has the gallery).
 *
 * @module
 */

import type { AstroIntegration } from "astro";
import { SPRITE_FILE } from "./sprite-file.ts";

/**
 * The integration that serves the sprite at /_astro/icons.<hash>.svg, under `astro dev` and in a
 * build.
 *
 * @returns It, for `integrations` in astro.config.
 */
export const iconSprite = (): AstroIntegration => ({
  name: "@markurtz/icons/sprite",
  hooks: {
    "astro:config:setup": ({ injectRoute }) => {
      injectRoute({
        pattern: `/${SPRITE_FILE}`,
        entrypoint: new URL("./sprite.ts", import.meta.url),
        prerender: true,
      });
    },
  },
});

/** The gallery's address. */
export const GALLERY_PATH = "/dev/icons";

/**
 * The gallery integration.
 *
 * @returns It, for `integrations` in astro.config.
 */
export const iconGallery = (): AstroIntegration => ({
  name: "@markurtz/icons/gallery",
  hooks: {
    "astro:config:setup": ({ command, injectRoute }) => {
      if (command !== "dev") return;
      injectRoute({
        pattern: GALLERY_PATH,
        entrypoint: new URL("./Gallery.astro", import.meta.url),
        prerender: false,
      });
    },
  },
});
