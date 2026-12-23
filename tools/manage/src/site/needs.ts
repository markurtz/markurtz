// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Needs you: what waits on a person across the site. It lists every page's failing checks, its
 * held marks, and the pictures that wait as drafts. Each names its page and the row it opens.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { RECORD_NAME } from "@markurtz/media-contract/records";
import { pageChecks, pagesIn, shownAt } from "./document.ts";

/** One thing that needs a person. */
export interface Need {
  /** The page's address, and its title. */
  readonly address: string;
  readonly title: string;
  /** The row on its page it opens. */
  readonly row: string;
  readonly message: string;
  /** What it is: a failing check (Publish waits), a held mark, or a picture kept as a draft. */
  readonly kind: "failed" | "held" | "draft";
}

/** The pictures of a page's record that wait as drafts, and what each lacks. */
const draftsOf = (content: string, folder: string): string[] => {
  const file = join(content, folder, RECORD_NAME);
  if (!existsSync(file)) return [];
  try {
    const record = parse(readFileSync(file, "utf8")) as {
      files?: { n: number; name: string; draft?: boolean; alt?: string }[];
    };
    return (record.files ?? [])
      .filter((f) => f.draft === true)
      .map((f) => `${f.name} waits as a draft${f.alt ? "" : ": it has no alt text"}`);
  } catch {
    // A record that can't be read is a failing check already.
    return [];
  }
};

/** Everything that needs a person, page by page: Home first, then by address. */
export const needsOf = (content: string, folders: readonly string[]): Need[] => {
  const asked = new Map(folders.map((f) => [shownAt(f), f]));
  // Every page in the site's order: Home first, then by address.
  return pagesIn(content).flatMap(({ address, title }) => {
    const folder = asked.get(address);
    if (folder === undefined) return [];
    const checks = pageChecks(content, folder, folders).map((f): Need => ({
      address,
      title,
      row: f.row,
      message: f.message,
      kind: f.warn ? "held" : "failed",
    }));
    const drafts = draftsOf(content, folder).map((message): Need => ({
      address,
      title,
      row: "pictures",
      message,
      kind: "draft",
    }));
    return checks.concat(drafts);
  });
};
