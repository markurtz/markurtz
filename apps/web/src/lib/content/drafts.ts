// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Drafts: a page whose page.yaml says `draft: true`, of any kind. The dev site shows every draft,
 * so a page can be seen while it is written; every build leaves them out, so no list, home row,
 * feed, search index or sitemap names one, and a pick or a list of addresses that names one skips
 * it rather than failing.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { PAGE_NAME, pathOfFolder } from "@markurtz/media-contract/records";
import { dirOf } from "@markurtz/content/kinds";
import { pointedAt } from "@markurtz/content/pointers";
import { DEV_SERVER } from "../env.ts";

/**
 * Whether drafts are shown: on Astro's dev server only. Every build, the tests' included, and any
 * code run outside Astro leave them out.
 */
export const DRAFTS_SHOWN: boolean = DEV_SERVER;

/** Each content folder's drafts, read once per build (a build's files don't change under it). */
const read = new Map<string, ReadonlySet<string>>();

/**
 * Every draft's folder in a content folder, such as `lab/recipes/biscuits`; templates (`_`
 * folders) and hidden folders left out. A page.yaml that doesn't parse is no draft here: reading it
 * fails where its kind is read.
 *
 * @param root The content folder.
 */
export const draftFolders = (root: string): ReadonlySet<string> => {
  const kept = read.get(root);
  if (kept) return kept;
  const found = new Set<string>();
  const walk = (folder: string): void => {
    const file = join(root, folder, PAGE_NAME);
    if (existsSync(file)) {
      try {
        const page = parse(readFileSync(file, "utf8")) as { draft?: unknown } | null;
        if (page?.draft === true) found.add(folder);
      } catch {
        // Reported where the page is read.
      }
    }
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true }))
      if (entry.isDirectory() && !entry.name.startsWith(".") && !entry.name.startsWith("_"))
        walk(folder ? `${folder}/${entry.name}` : entry.name);
  };
  if (existsSync(root)) walk("");
  read.set(root, found);
  return found;
};

/** The page paths of the drafts a build leaves out (none on the dev site), as media records name them. */
export const draftPaths = (root: string, shown: boolean = DRAFTS_SHOWN): string[] =>
  shown ? [] : [...draftFolders(root)].map(pathOfFolder);

/** The drafts of one kind a build leaves out (none on the dev site), by their folders' names. */
export const draftSlugs = (
  root: string,
  kind: string,
  shown: boolean = DRAFTS_SHOWN,
): ReadonlySet<string> => {
  const at = `${dirOf(kind)}/`;
  const folders = shown ? [] : [...draftFolders(root)];
  return new Set(folders.filter((f) => f.startsWith(at)).map((f) => f.slice(at.length)));
};

/** Forgets the drafts read, for a test that changes its content folder. */
export const forgetDrafts = (): void => read.clear();

/** Whether an address names one of the drafts. */
export const namesDraft = (address: string, drafts: ReadonlySet<string>): boolean =>
  drafts.size > 0 && pointedAt(address, [...drafts]) !== undefined;
