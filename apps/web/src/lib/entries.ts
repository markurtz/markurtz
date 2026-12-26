// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the cards and timelines show that pages say in other words: a year from a date, a
 * repository's owner and name, a paper's links elsewhere, a role's dates and what was built there.
 *
 * @module
 */

import { dirOf } from "@markurtz/content/kinds";

/**
 * An entry's address on the site, from its id or slug: its card on its list for software, a paper
 * or a talk, and its own page for a project, a recipe or an experiment.
 */
export const entryPath = {
  software: (id: string): string => `professional/software/#${id}`,
  research: (id: string): string => `professional/research/#${id}`,
  talk: (id: string): string => `professional/speaking/#${id}`,
  project: (slug: string): string => `lab/projects/${slug}/`,
  recipe: (slug: string): string => `lab/recipes/${slug}/`,
  experiment: (slug: string): string => `lab/experiments/${slug}/`,
} as const;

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

/** A role's or a school's dates, as shown: `2019–2025`, or `2025–now` while it goes on. */
export const roleWhen = (r: {
  readonly date: string;
  readonly until?: string | undefined;
}): string => `${r.date}–${r.until ?? "now"}`;

/** A role's or a school's titles, each with its own dates when it has them. */
export const roleTitles = (
  titles: readonly (string | { readonly title: string; readonly when?: string | undefined })[],
): { readonly title: string; readonly when?: string | undefined }[] =>
  titles.map((t) => (typeof t === "string" ? { title: t } : t));

/** The kinds a role's `built` can name. */
const BUILT_KINDS = ["software", "research", "talk", "project"] as const;

/** A kind a role's `built` names. */
type BuiltKind = (typeof BUILT_KINDS)[number];

/** Those kinds by the folder their addresses are in. */
const BUILT: ReadonlyMap<string, BuiltKind> = new Map(BUILT_KINDS.map((k) => [dirOf(k), k]));

/**
 * What a role or a school names as made there, by kind and id; an address in no such folder
 * has no kind, for its check to name.
 */
export const builtOf = (
  built: readonly string[] = [],
): { readonly path: string; readonly kind?: BuiltKind; readonly id: string }[] =>
  built.map((path) => {
    const at = path.replace(/^\/|\/$/g, "").split("/");
    const id = at.pop() as string;
    const kind = BUILT.get(at.join("/"));
    return kind ? { path, kind, id } : { path, id };
  });
