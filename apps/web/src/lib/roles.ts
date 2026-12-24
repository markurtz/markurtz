// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where work was done: the role or school a piece of work belongs to, as the small chip its card
 * carries, and a role's own count links to everything done there.
 *
 * @module
 */

import { fill, startYear } from "./cards";
import { content, type Post, type Role, type School } from "./content";
import type { PageContext } from "./html";
import { yearOf } from "./entries";

/** A role or a school, by its id: the `org` a piece of work names. */
export const roleById = (id: string): Role | School | undefined =>
  [...content.roles, ...content.education].find((r) => r.id === id);

/** The chip a card shows for where its work was done: the role's name, linking to its card. */
export interface RoleChip {
  readonly href: string;
  readonly label: string;
}

/**
 * The chip for a piece of work's role or school; none for work on my own or an unknown id.
 *
 * @param ctx The page's link helpers.
 * @param org The work's `org`.
 */
export const roleChip = (ctx: PageContext, org: string | undefined): RoleChip | undefined => {
  const r = org ? roleById(org) : undefined;
  return r?.id ? { href: ctx.href(`professional/#${r.id}`), label: r.title } : undefined;
};

/**
 * The role a post was written in: the one it names, if any; else, for a professional post, the job
 * whose years hold its date, and in a year two jobs share, the later one, which the earlier one
 * handed over to. Other posts, and those from years between jobs, have none.
 *
 * @param p The post.
 */
export const postRole = (p: Pick<Post, "date" | "section" | "org">): string | undefined => {
  if (p.org) return p.org === "personal" ? undefined : p.org;
  if (p.section !== "professional") return undefined;
  const year = yearOf(p.date);
  return content.roles
    .filter((r) => startYear(r) <= year && year <= (r.until ? yearOf(r.until) : Infinity))
    .toSorted((a, b) => startYear(b) - startYear(a))[0]?.id;
};

/** Research kinds that count as papers, as the Research list's Kind filter names them. */
const PAPER_KINDS = ["conference", "preprint", "report"] as const;

/**
 * A role's or school's count links: how many projects, papers, patents, talks and posts it has,
 * each opening its list filtered to it. A kind it has none of is left out.
 *
 * @param ctx The page's link helpers.
 * @param r The role or school.
 * @returns Each link's address and words, in that order.
 */
export const roleCounts = (
  ctx: PageContext,
  r: Role | School,
): (readonly [href: string, words: string])[] => {
  const id = r.id;
  if (!id) return [];
  const at = (path: string, more = ""): string => `${ctx.href(path)}?role=${id}${more}`;
  const papers = content.research.filter((p) => p.org === id && p.kind !== "Patent").length;
  const patents = content.research.filter((p) => p.org === id && p.kind === "Patent").length;
  const counts: [n: number, href: string, key: Parameters<typeof fill>[0]][] = [
    [
      content.software.filter((s) => s.org === id).length,
      at("professional/software/"),
      "role.nSoftware",
    ],
    [
      papers,
      at("professional/research/", PAPER_KINDS.map((k) => `&kind=${k}`).join("")),
      "role.nPapers",
    ],
    [patents, at("professional/research/", "&kind=patent"), "role.nPatents"],
    [content.talks.filter((k) => k.org === id).length, at("professional/speaking/"), "role.nTalks"],
    [content.posts.filter((p) => postRole(p) === id).length, at("blog/"), "role.nPosts"],
  ];
  return counts
    .filter(([n]) => n > 0)
    .map(([n, href, key]) => [href, fill(key, { n, s: n === 1 ? "" : "s" })] as const);
};
