// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Lab's experiments: one folder each in `src/content/lab/experiments/`, holding its page.yaml (what
 * I wanted to know, what I tried and what happened, under facts, then its body rows) and, once it
 * has pictures, its media.yaml. Each is read and checked by the experiment kind's own schema; a
 * draft is left out of a build where every page is read. Its record is checked against it here,
 * as a recipe's is: the experiments are read apart from the collections the other records name.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { dirOf } from "@markurtz/content/kinds";
import type { PageLayout } from "@markurtz/content/schema";
import { yearOf } from "@markurtz/content/dates";
import { coverFile, fileKey, itemPath, parseItemPath } from "@markurtz/media-contract/records";
import { DRAFTS_SHOWN, draftFolders } from "./drafts.ts";
import { ContentError, MEDIA_RECORDS, type Content } from "./load.ts";
import { layoutIssues } from "./pages.ts";
import { readFolders, readSiteFile } from "./short.ts";

/** The experiments' folder, inside the content folder: one folder per experiment. */
export const EXPERIMENTS_DIR = dirOf("experiment");

/** One experiment, as its page and its card read it. */
export interface Experiment {
  /** Its folder's name, and its address's last part. */
  readonly slug: string;
  readonly title: string;
  readonly summary?: string | undefined;
  /** When it ran, as written: a year, a month or a day. */
  readonly date: string;
  /** The year it sits under in the list. */
  readonly year: number;
  /** How it stands, from site.yaml's labels.experiments.status. */
  readonly status: string;
  readonly tags: readonly string[];
  /** One line: what I wanted to know. */
  readonly question: string;
  /** What I tried, in Markdown. */
  readonly setup: string;
  /** What happened, in Markdown; none while it runs. */
  readonly result?: string | undefined;
  /** The pages it goes with, by address. */
  readonly related: readonly string[];
  readonly pin?: boolean | undefined;
  /** Its top and its body rows, as a written page lays them out. */
  readonly layout: PageLayout;
  /** Its photo's key, once it has one: its first cover its record shows, else the record's first. */
  readonly image?: string | undefined;
}

/**
 * Every experiment, newest first, then in name order.
 *
 * @param root The content folder.
 */
export const readExperiments = (root: string): Experiment[] =>
  // Code run outside the web app, such as the repo's own tasks, has no content folder to read.
  !existsSync(join(root, EXPERIMENTS_DIR))
    ? []
    : readFolders(root, EXPERIMENTS_DIR, ["experiment"], readSiteFile(root))
        .map(({ id, page }): Experiment => {
          const p = page as Record<string, unknown> & {
            title: string;
            status: string;
            question: string;
            setup: string;
            sections?: PageLayout["sections"];
            blocks?: PageLayout["blocks"];
            top?: PageLayout["top"];
          };
          // YAML reads a bare year as a number.
          const date = String(p["date"]);
          return {
            slug: id,
            title: p.title,
            summary: p["summary"] as string | undefined,
            date,
            year: yearOf(date),
            status: p.status,
            tags: (p["tags"] as string[] | undefined) ?? [],
            question: p.question,
            setup: p.setup,
            result: p["result"] as string | undefined,
            related: (p["related"] as string[] | undefined) ?? [],
            pin: p["pin"] as boolean | undefined,
            layout: {
              ...(p.top && { top: p.top }),
              flow: "written",
              sections: p.sections ?? [],
              blocks: p.blocks ?? [],
            },
          };
        })
        .toSorted(
          (a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.slug.localeCompare(b.slug),
        );

/**
 * The slugs of the draft experiments a build leaves out: none on the dev site, which shows them.
 *
 * @param root The content folder.
 * @param showDrafts Whether drafts are shown.
 */
export const draftExperiments = (
  root: string,
  showDrafts: boolean = DRAFTS_SHOWN,
): ReadonlySet<string> =>
  new Set(
    showDrafts
      ? []
      : [...draftFolders(root)]
          .filter((f) => f.startsWith(`${EXPERIMENTS_DIR}/`))
          .map((f) => f.slice(EXPERIMENTS_DIR.length + 1)),
  );

/**
 * The experiments with their photos, checked against the media records.
 *
 * @param list The experiments.
 * @param content The live records, and the page paths of the draft ones.
 * @param left The slugs of the draft experiments the build left out, which are no strays.
 * @throws When a record names no experiment, or a page names a picture its record doesn't have.
 */
export const withPictures = (
  list: readonly Experiment[],
  content: Pick<Content, "records" | "drafts">,
  left: ReadonlySet<string> = new Set(),
): Experiment[] => {
  const slugs = new Set(list.map((e) => e.slug));
  const stray = [...content.records.keys(), ...content.drafts].filter((path) => {
    const at = parseItemPath(path);
    return at?.kind === "experiment" && !slugs.has(at.slug) && !left.has(at.slug);
  });
  if (stray.length)
    throw new ContentError(
      MEDIA_RECORDS,
      stray.map(
        (path) => `${path}/media.yaml: no experiment "${path.slice(path.lastIndexOf("/") + 1)}"`,
      ),
    );
  // A draft's record isn't among those given, so its page's pictures can't be checked yet.
  const pages = list
    .map((e) => ({ path: itemPath("experiment", e.slug), layout: e.layout }))
    .filter(({ path }) => !content.drafts.has(path));
  const issues = layoutIssues(pages, new Map(content.records));
  if (issues.length) throw new ContentError(MEDIA_RECORDS, issues);
  return list.map((e) => {
    const path = itemPath("experiment", e.slug);
    const record = content.records.get(path);
    const cover = record && coverFile(record, e.layout.top?.covers);
    return cover ? { ...e, image: fileKey(path, cover.n) } : e;
  });
};
