// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A Lab project's parts: one for each of its build, design and code blocks, each with its own words
 * from the project's body.
 *
 * @module
 */

import { useTranslations } from "../../i18n/utils.ts";
import { PROJECT_VIEWS, type Project, type ProjectRecord, type ProjectView } from "./schema.ts";

/** The block for each project part, by part. */
const VIEW_BLOCK = { builds: "build", designs: "design", code: "code" } as const;

/** The parts a project has: one for each of its build, design and code blocks, in that order. */
const viewsOf = (r: ProjectRecord): ProjectView[] => PROJECT_VIEWS.filter((v) => r[VIEW_BLOCK[v]]);

/**
 * A project's words, by part: the body before any `## ` heading is its first part's, and each
 * `## How I built it`, `## The plans` or `## The code` starts a later part's. Headings inside
 * fenced code don't count.
 *
 * @param r The project's record.
 * @returns Each part's words in Markdown, and what is wrong with the body.
 */
export const projectProse = (
  r: ProjectRecord,
): { texts: Partial<Record<ProjectView, string>>; issues: string[] } => {
  const t = useTranslations("en");
  const views = viewsOf(r);
  const heads = new Map(PROJECT_VIEWS.map((v) => [t(`lab.about.${v}`), v]));
  const texts: Partial<Record<ProjectView, string>> = {};
  const issues: string[] = [];
  let part: ProjectView | undefined = views[0];
  let lines: string[] = [];
  let fence: string | undefined;
  const close = (): void => {
    const words = lines.join("\n").trim();
    if (part && words) texts[part] = words;
    lines = [];
  };
  for (const line of (r.body ?? "").split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark.startsWith(fence))) fence = fence ? undefined : mark;
    const head = fence || mark ? undefined : /^ {0,3}## +(.*?)(?: +#+)? *$/.exec(line)?.[1];
    if (head === undefined) {
      lines.push(line);
      continue;
    }
    close();
    const next = heads.get(head);
    const at = (v: ProjectView | undefined): number => (v ? views.indexOf(v) : -1);
    if (next === undefined || at(next) < 1 || at(next) <= at(part)) {
      const allowed = views.slice(1).map((v) => `"## ${t(`lab.about.${v}`)}"`);
      issues.push(
        `${r.slug}/page.yaml: intro: "## ${head}" isn't a heading for a later part of it, in order; ${
          allowed.length
            ? `use ${allowed.join(" or ")}`
            : "with one part, write its words without a ## heading"
        }`,
      );
      part = undefined;
    } else part = next;
  }
  close();
  return { texts, issues };
};

/** A project's pages: one for each of its build, design and code, in that order. */
export const projectViews = (r: ProjectRecord & { readonly img: string }): Project[] => {
  const { build, design, code, body: _body, ...shared } = r;
  const views = viewsOf(r);
  const { texts } = projectProse(r);
  return views.map((sub): Project => {
    // A project has a view only for a block it has.
    const block = { build, design, code }[VIEW_BLOCK[sub]] as NonNullable<
      typeof build | typeof design | typeof code
    >;
    const { link, status, ...rest } = block as typeof block & {
      link?: Project["ext"];
      status?: string;
      plans?: string | number;
    };
    // Plans by number are a file's address by now (withPlans in pictures.ts); one with no file fails its check.
    if (typeof rest.plans === "number") delete rest.plans;
    return Object.assign({}, shared, rest as Omit<typeof rest, "plans"> & { plans?: string }, {
      sub,
      views,
      badge: status,
      ext: link,
      text: texts[sub],
    });
  });
};
