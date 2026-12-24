// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The words for site.yaml's `orgs`: each role's or school's name, as its Experience entry gives it
 * (`red-hat` reads "Red Hat"), so "Written at" and a table's column offer names, not ids. Read
 * with the settings, so a form draws them from the first; read again after a failed read.
 *
 * @module
 */

import { readSite, type Site } from "@markurtz/content/site";
import { readEntries } from "../structure/api.ts";

/** The list of orgs in site.yaml, and the value that means work done on my own. */
const ORGS = "orgs";
const OWN = "personal";

let asked: Promise<ReadonlyMap<string, string>> | undefined;

/** Each org's name, by its id; none when the roles can't be read. */
export const orgWords = (): Promise<ReadonlyMap<string, string>> =>
  (asked ??= readEntries(["experience"], {})
    .then(
      (got): ReadonlyMap<string, string> =>
        new Map([
          [OWN, "Personal"],
          ...got.entries.map((e): [string, string] => [
            e.folder.split("/").at(-1) ?? e.folder,
            e.title,
          ]),
        ]),
    )
    .catch(() => {
      asked = undefined;
      return new Map<string, string>();
    }));

/** Forgets the names read, for a test. */
export const forgetOrgWords = (): void => {
  asked = undefined;
};

/** The settings as read, with each org's name as its words (a word site.yaml gives kept). */
export const siteWithOrgs = async (raw: unknown): Promise<Site> => {
  const site = readSite(raw);
  const list = site.labels.get(ORGS);
  if (!list) return site;
  const names = await orgWords();
  const labels = new Map(site.labels);
  labels.set(ORGS, { ...list, words: { ...Object.fromEntries(names), ...list.words } });
  return { ...site, labels };
};
