// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the cards of software, papers and talks show that their pages say in other words: a
 * year from a date, a repository's owner and name, a paper's links elsewhere.
 *
 * @module
 */

/** The year of an entry's date, `2024` or `2024-10`. */
export const yearOf = (date: string): number => Number(date.slice(0, 4));

/**
 * A piece of software's owner and name as its card shows them, `owner/name`: its repository's,
 * or, with no repository, the account it was made under and its title.
 */
export const repoName = (r: {
  readonly repo?: string | undefined;
  readonly owner?: string | undefined;
  readonly title: string;
}): { readonly owner: string; readonly name: string } => {
  if (r.repo === undefined) return { owner: r.owner ?? "", name: r.title };
  const [owner, name] = r.repo.split("/") as [string, string];
  return { owner, name };
};

/**
 * A paper's links elsewhere, each with its label, in the order its page writes them. A file of
 * its own, by number, comes from its media record instead, which leads them.
 */
export const paperLinks = (p: {
  readonly links?: Readonly<Record<string, string | number>> | undefined;
}): { readonly label: string; readonly url: string }[] =>
  Object.entries(p.links ?? {}).flatMap(([label, url]) =>
    typeof url === "string" ? [{ label, url }] : [],
  );
