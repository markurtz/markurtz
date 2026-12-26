// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tool's own logs: a file of JSON lines, one added at a time.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";

/**
 * The entries of a log, oldest first; none for a file that isn't there. A line cut short (the app
 * stopped as it wrote) is left out.
 *
 * @param entryOf The entry a line's JSON is; undefined for one that isn't this log's.
 */
export const readLines = <T>(file: string, entryOf: (line: unknown) => T | undefined): T[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .flatMap((text): T[] => {
          let line: unknown;
          try {
            line = JSON.parse(text);
          } catch {
            return [];
          }
          const entry = entryOf(line);
          return entry === undefined ? [] : [entry];
        })
    : [];
