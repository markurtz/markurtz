// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads and checks the content files from disk, for scripts that run outside Astro.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContent, type Content, type ContentFile } from "../../../src/lib/content/load.ts";

/** The content folder, relative to the repo. */
export const CONTENT_DIR = "content";

/** One content file's path. */
export const contentPath = (name: ContentFile, dir = CONTENT_DIR): string =>
  join(dir, `${name}.yaml`);

/** Every content file, read from disk and checked. */
export const readContent = (dir = CONTENT_DIR): Content =>
  loadContent((name) => readFileSync(contentPath(name, dir), "utf8"));
