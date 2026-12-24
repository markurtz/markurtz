// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The words for site.yaml's `orgs`: each role's or school's name, as its Experience entry gives it
 * (`red-hat` reads "Red Hat"), so "Written at" offers names, not ids. Read once, and again after a
 * failed read.
 *
 * @module
 */

import { useEffect, useState } from "react";
import { readEntries } from "../structure/api.ts";

/** The value that means work done on my own. */
const OWN = "personal";

let asked: Promise<ReadonlyMap<string, string>> | undefined;

/** Each org's name, by its id. */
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

/** Each org's name, once read, when `on`; none until then or when off. */
export const useOrgWords = (on: boolean): ReadonlyMap<string, string> | undefined => {
  const [words, setWords] = useState<ReadonlyMap<string, string>>();
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    void orgWords().then((w) => live && setWords(w));
    return () => {
      live = false;
    };
  }, [on]);
  return words;
};
