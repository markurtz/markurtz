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

import { join } from "node:path";
import { pathOfFolder } from "@markurtz/media-contract/records";
import { pageChecks } from "./document.ts";
import { pageAt, pagesIn, type RecordFile, recordIn, shownAt, titlesIn } from "./files.ts";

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

/** Every page, by its album as the pictures name it, for the panel's part of Needs you. */
export const needsPages = (content: string, folders: readonly string[]): NeedsPage[] => {
  const titles = titlesIn(content);
  return folders.map((folder) => {
    const address = shownAt(folder);
    return { album: pathOfFolder(folder), address, title: titles.get(address) ?? address };
  });
};

/** The pictures of a page's record that wait as drafts, and what each lacks. */
const draftsOf = (record: RecordFile | undefined): string[] =>
  (record?.files ?? [])
    .filter((f) => f["draft"] === true)
    .map((f) => `${f["name"]} waits as a draft${f["alt"] ? "" : ": it has no words"}`);

/** Everything that needs a person, page by page: Home first, then by address. */
export const needsOf = (
  content: string,
  folders: readonly string[],
  only?: ReadonlySet<string>,
): Need[] => {
  const asked = new Map(folders.map((f) => [shownAt(f), f]));
  // Every page in the site's order: Home first, then by address.
  return pagesIn(content).flatMap(({ address, title, kind }) => {
    const folder = asked.get(address);
    if (folder === undefined || (only !== undefined && !only.has(folder))) return [];
    const record = recordIn(join(content, folder));
    const page: Need[] = pageAt(content, folder)?.draft
      ? [{ address, title, row: "details", message: "A draft: not on the site yet", kind: "page" }]
      : [];
    const empty: Need[] =
      kind === "album" && !record?.fault && !record?.files.length
        ? [{ address, title, row: "pictures", message: "No pictures yet", kind: "empty" }]
        : [];
    const checks = pageChecks(content, folder, folders).map((f): Need => ({
      address,
      title,
      row: f.row,
      message: f.message,
      kind: f.warn ? "held" : "failed",
    }));
    const drafts = draftsOf(record).map((message): Need => ({
      address,
      title,
      row: "pictures",
      message,
      kind: "draft",
    }));
    return page.concat(empty, checks, drafts);
  });
};

/** How an entry stands on its list: an album with nothing in it, one with something to see to, or ready. */
export type ListState = "no pictures" | "to check" | "ready";

/** An entry's pictures, when it keeps a record or is an album, and how it stands. */
export interface Standing {
  readonly pictures?: number;
  readonly state: ListState;
}

/**
 * How each of some entries stands on its list, as Needs you judges it: its checks, held marks,
 * draft and draft pictures, and whether an album has any pictures.
 *
 * @param all Every page folder, which a page's links are checked against.
 * @param folders The entries to judge.
 */
export const standingsOf = (
  content: string,
  all: readonly string[],
  folders: readonly string[],
): Map<string, Standing> => {
  const needs = needsOf(content, all, new Set(folders));
  const byAddress = new Map<string, Need[]>();
  for (const n of needs) byAddress.set(n.address, [...(byAddress.get(n.address) ?? []), n]);
  return new Map(
    folders.map((folder) => {
      const own = byAddress.get(shownAt(folder)) ?? [];
      const record = recordIn(join(content, folder));
      const pictures = record?.fault ? undefined : record?.files.length;
      const state: ListState = own.some((n) => n.kind === "empty")
        ? "no pictures"
        : own.length
          ? "to check"
          : "ready";
      return [folder, { ...(pictures === undefined ? {} : { pictures }), state }];
    }),
  );
};
