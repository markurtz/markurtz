// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's content, read by the API from the same YAML files and checked by the same schemas the
 * site uses (N-149), so an oEmbed answer can never disagree with a page.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContent, type Content } from "../../../src/lib/content/load.ts";

export type { Content };

/** Reads and checks every content file in a folder. */
export const readContent = (dir: string): Content =>
  loadContent((name) => readFileSync(join(dir, `${name}.yaml`), "utf8"));
