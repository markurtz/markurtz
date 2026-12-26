// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The words for site.yaml's `orgs`: each role's or school's name, as its Experience entry gives it
 * (`red-hat` reads "Red Hat"), so "Written at" and a table's column offer names, not ids. Read
 * with the settings, so a form draws them from the first, and read afresh for each form: a role
 * added, renamed or deleted since the last one is as it is now.
 *
 * @module
 */

import { readSite, type Site } from "@markurtz/content/site";
import { readEntries } from "../structure/api.ts";

/** The list of orgs in site.yaml, and the value that means work done on my own. */
const ORGS = "orgs";
const OWN = "personal";

/** The read on its way, shared by the forms that ask while it is. */
let asked: Promise<ReadonlyMap<string, string>> | undefined;

/**
 * Each org's name, by its id; none when the roles can't be read. A role with no title yet has no
 * name to give, so its id stands.
 */
export const orgWords = (): Promise<ReadonlyMap<string, string>> => {
  if (asked) return asked;
  const mine = readEntries(["experience"], {})
    .then(
      (got): ReadonlyMap<string, string> =>
        new Map([
          [OWN, "Personal"],
          ...got.entries
            .filter((e) => e.title.trim() !== "")
            .map((e): [string, string] => [e.folder.split("/").at(-1) ?? e.folder, e.title]),
        ]),
    )
    .catch(() => new Map<string, string>())
    .finally(() => {
      if (asked === mine) asked = undefined;
    });
  asked = mine;
  return mine;
};

/** Forgets a read on its way, for a test. */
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
