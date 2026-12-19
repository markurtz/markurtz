// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The sprite's file name, apart from the library because it hashes the sprite with Node's crypto:
 * only the site's build and its Astro parts need it.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { sprite } from "../index.ts";

/**
 * The sprite's path under the site: with the bundled files in `_astro/`, named by a hash of its
 * content so a changed sprite gets a new address and a cached one is never stale.
 */
export const SPRITE_FILE = `_astro/icons.${createHash("sha256").update(sprite()).digest("hex").slice(0, 10)}.svg`;
