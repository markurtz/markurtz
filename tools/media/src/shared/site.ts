// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where the site's content lives: the items' files and their media records. The media command
 * edits them in this repo; Mark reviews and commits the change, and the site updates on its next
 * deploy. `MEDIA_SITE` names another site folder, for the tests.
 *
 * @module
 */

import { join, resolve } from "node:path";

/** The site's folder: apps/web in this repo, or `MEDIA_SITE`. */
export const siteDir = (): string =>
  process.env["MEDIA_SITE"] ?? resolve(import.meta.dirname, "../../../../apps/web");

/** The site's content folder. */
export const contentDir = (): string => join(siteDir(), "src/content");
