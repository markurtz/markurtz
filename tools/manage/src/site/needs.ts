// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Needs you: what waits on a person across the site. It lists every page's failing checks, its
 * held marks, the pictures that wait as drafts, pages that are drafts, and albums with no
 * pictures yet. Each names its page and the row it opens. The panel adds, for each album with a
 * folder here, its pictures blocked and its guesses to check, which only the pictures show.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { pathOfFolder, RECORD_NAME } from "@markurtz/media-contract/records";
import { pageChecks, pagesIn, shownAt } from "./document.ts";

/** One thing that needs a person. */
export interface Need {
  /** The page's address, and its title. */
  readonly address: string;
  readonly title: string;
  /** The row on its page it opens. */
  readonly row: string;
  readonly message: string;
  /**
   * What it is: a failing check (Publish waits), a held mark, a picture kept as a draft, a page
   * that is a draft, or an album with nothing in it yet.
   */
  readonly kind: "failed" | "held" | "draft" | "page" | "empty";
}

/** A page whose pictures the panel reads for Needs you: its album, address and title. */
export interface NeedsPage {
  readonly album: string;
  readonly address: string;
  readonly title: string;
}

/** Whether a page's page.yaml says it is a draft. */
const isDraft = (content: string, folder: string): boolean => {
  try {
    const doc = parse(readFileSync(join(content, folder, "page.yaml"), "utf8")) as {
      draft?: unknown;
    } | null;
    return doc?.draft === true;
  } catch {
    return false;
  }
};

/** How many pictures a page's record holds; undefined when it has no record or it can't be read. */
const picturesOf = (content: string, folder: string): number | undefined => {
  const file = join(content, folder, RECORD_NAME);
  if (!existsSync(file)) return 0;
  try {
    const record = parse(readFileSync(file, "utf8")) as { files?: unknown[] } | null;
    return Array.isArray(record?.files) ? record.files.length : 0;
  } catch {
    return undefined;
  }
};

/** Every page, by its album as the pictures name it, for the panel's part of Needs you. */
export const needsPages = (content: string, folders: readonly string[]): NeedsPage[] => {
  const titles = new Map(pagesIn(content).map((p) => [p.address, p.title]));
  return folders.map((folder) => {
    const address = shownAt(folder);
    return { album: pathOfFolder(folder), address, title: titles.get(address) ?? address };
  });
};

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
      .map((f) => `${f.name} waits as a draft${f.alt ? "" : ": it has no words"}`);
  } catch {
    // A record that can't be read is a failing check already.
    return [];
  }
};

/** Everything that needs a person, page by page: Home first, then by address. */
export const needsOf = (content: string, folders: readonly string[]): Need[] => {
  const asked = new Map(folders.map((f) => [shownAt(f), f]));
  // Every page in the site's order: Home first, then by address.
  return pagesIn(content).flatMap(({ address, title, kind }) => {
    const folder = asked.get(address);
    if (folder === undefined) return [];
    const page: Need[] = isDraft(content, folder)
      ? [{ address, title, row: "details", message: "A draft: not on the site yet", kind: "page" }]
      : [];
    const empty: Need[] =
      kind === "album" && picturesOf(content, folder) === 0
        ? [{ address, title, row: "pictures", message: "No pictures yet", kind: "empty" }]
        : [];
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
    return page.concat(empty, checks, drafts);
  });
};
