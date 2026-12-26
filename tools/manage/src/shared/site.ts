// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where the site's content lives: the items' files and their media records. The Site manager
 * edits them in this repo; Mark reviews and commits the change, and the site updates on its next
 * deploy. `MANAGE_SITE` names another site folder, for the tests.
 *
 * @module
 */

import { join, resolve } from "node:path";

/** The site's folder: apps/web in this repo, or `MANAGE_SITE`. */
export const siteDir = (): string =>
  process.env["MANAGE_SITE"] ?? resolve(import.meta.dirname, "../../../../apps/web");

/** The site's content folder. */
export const contentDir = (): string => join(siteDir(), "src/content");

/**
 * Where the real media host's base is kept while the dev site's PUBLIC_MEDIA_BASE points at the
 * Site manager: the jobs that upload read it from here.
 */
export const REAL_BASE = "MANAGE_MEDIA_BASE";
