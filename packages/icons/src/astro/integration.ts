// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An Astro integration that adds the icon gallery at /dev/icons while `astro dev` runs (N-077).
 * A build never has the page.
 *
 * @module
 */

import type { AstroIntegration } from "astro";

/** The gallery's address. */
export const GALLERY_PATH = "/dev/icons";

/**
 * The integration.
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
