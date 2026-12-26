// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Albums', projects' and hosted posts' page documents (`page.yaml` in each page's folder) as the
 * pages read them: an album's dates as shown and its place in Studio's list, a project's summary
 * and year, a post's keys as the blog lists them.
 *
 * @module
 */

import { type MediaRecord, parseItemPath, pathOfFolder } from "@markurtz/media-contract/records";
import { pageIssues } from "@markurtz/content/checks";
import { firstDay, siteOrder, yearOf } from "@markurtz/content/dates";
import { dirOf } from "@markurtz/content/kinds";
import type { PageLayout } from "@markurtz/content/schema";
import { spanText } from "../dates.ts";
import type { Content, Entry } from "./load.ts";
import { ContentError, MEDIA_RECORDS } from "./problems.ts";
import type {
  AlbumPage,
  HostedPage,
  HostedPost,
  ProjectPage,
  ProjectRecord,
  WorkRecord,
} from "./schema.ts";

/** A page document's layout, by its page path: what the page checks read. */
export interface PageOf {
  /** Its page path, such as `studio/albums/antarctica`. */
  readonly path: string;
  readonly layout: Pick<PageLayout, "top" | "intro" | "sections" | "blocks">;
  /** Set when its page document is a draft (`draft: true`): no page shows it. */
  readonly draft?: true;
}

/** A page document's layout keys, as the page checks take them. */
export const layoutOf = (doc: PageOf["layout"]): PageOf["layout"] => ({
  top: doc.top,
  intro: doc.intro,
  sections: doc.sections,
  blocks: doc.blocks,
});

/** Page documents read from their folders in `dir`, by page path. */
export const pagesOf = (
  dir: string,
  docs: readonly Entry<PageOf["layout"] & { readonly draft?: true | undefined }>[],
): PageOf[] =>
  docs.map(({ id, data }) => ({
    path: pathOfFolder(`${dir}/${id}`),
    layout: layoutOf(data),
    ...(data.draft && { draft: true }),
  }));

/**
 * What is wrong in pages' layouts against their media records: covers, blocks and rules that name
 * pictures, tags, places or cameras the record doesn't have. A page with no record has nothing to
 * name. Its own folder's `page.yaml` is named in each line.
 *
 * @param pages The pages, by page path.
 * @param records Every media record, drafts included, by page path.
 */
export const layoutIssues = (
  pages: readonly PageOf[],
  records: ReadonlyMap<string, MediaRecord>,
): string[] =>
  pages.flatMap(({ path, layout }) => {
    const items = (records.get(path)?.files ?? []).map((f) => ({
      id: f.n,
      who: f.tags?.who,
      what: f.tags?.what,
      scene: f.tags?.scene,
      place: f.place,
      camera: f.camera,
    }));
    return pageIssues(layout, { items }).map((m) => `${path}/page.yaml: ${m}`);
  });

/** The card's year when a span crosses into another, such as 2024–25. */
const shownOf = (date: string, until: string | undefined): string | undefined =>
  until && yearOf(until) !== yearOf(date)
    ? `${yearOf(date)}–${String(yearOf(until)).slice(2)}`
    : undefined;

/**
 * Studio's albums as their pages read them, each in its place in the list: newest first by the
 * day it began.
 *
 * @param entries Each album's page document, by its folder's name.
 */
export const albumRecords = (entries: readonly Entry<AlbumPage>[]): Entry<WorkRecord>[] =>
  entries
    .toSorted(
      (a, b) =>
        firstDay(b.data.date).localeCompare(firstDay(a.data.date)) || a.id.localeCompare(b.id),
    )
    .map(({ id, data: p }, i) => ({
      id,
      data: {
        order: i + 1,
        slug: id,
        ...(p.priority && { priority: p.priority }),
        region: p.region,
        title: p.title,
        place: p.place,
        ...(p.area && { area: p.area }),
        year: yearOf(p.date),
        ...(shownOf(p.date, p.until) && { shown: shownOf(p.date, p.until) }),
        dates: p.when ?? spanText(p.date, p.until),
        camera: p.camera,
        ...(p.lenses && { lenses: p.lenses }),
        editor: p.editor,
        ...(p.manyTrips && { manyTrips: true }),
        moment: p.summary,
        ...(p.intro && { story: p.intro }),
        kinds: p.tags,
        ...(p.yt && { yt: p.yt }),
        ...(p.top?.covers && { covers: p.top.covers }),
      },
    }));

/**
 * Lab's projects as their pages read them, each in its place in the site's order: pinned first,
 * then newest first.
 *
 * @param entries Each project's page document, by its folder's name.
 */
export const projectRecords = (entries: readonly Entry<ProjectPage>[]): Entry<ProjectRecord>[] =>
  entries
    .toSorted((a, b) => siteOrder({ ...a.data, id: a.id }, { ...b.data, id: b.id }))
    .map(({ id, data }, i) => ({ id, data: projectRecord(id, data, i + 1) }));

/**
 * A Lab project as its pages read it.
 *
 * @param slug Its folder's name.
 * @param p Its page document.
 * @param order Its place in the site's order.
 */
export const projectRecord = (slug: string, p: ProjectPage, order: number): ProjectRecord => ({
  order,
  title: p.title,
  desc: p.summary,
  year: yearOf(p.date),
  ...(p.yt && { yt: p.yt }),
  type: p.type,
  tags: p.tags,
  ...(p.priority && { priority: p.priority }),
  gear: p.gear,
  ...(p.build && { build: p.build }),
  ...(p.design && { design: p.design }),
  ...(p.code && { code: p.code }),
  slug,
  ...(p.intro && { body: p.intro }),
  ...(p.top?.covers && { covers: p.top.covers }),
  ...(p.steps && { steps: p.steps }),
});

/**
 * A hosted post as the blog reads it.
 *
 * @param p Its page document.
 * @param id Its folder's name, to name it in a problem with its facts.
 */
export const hostedPost = (p: HostedPage, id: string = p.title): HostedPost => ({
  title: p.title,
  date: p.date,
  section: p.section,
  sub: p.sub,
  ...(p.summary && { summary: p.summary }),
  ...(p.org && { org: p.org }),
  ...(p.img && { img: p.img }),
  ...(p.read && { read: p.read }),
  ...(p.pin && { pin: true }),
  ...(p.list && { list: p.list }),
  ...(p["first ran"] && { firstRan: firstRanOf(p["first ran"], p.date, id) }),
});

/**
 * Where a post first ran, from its Markdown link (`[Medium](https://…)`) or the name alone. The
 * link becomes the page's canonical address, so it must be a web address.
 */
const firstRanOf = (
  written: string,
  date: string,
  id: string,
): NonNullable<HostedPost["firstRan"]> => {
  const link = /^\[([^\]]+)\]\((\S+)\)$/.exec(written);
  if (!link) return { source: written, date };
  const url = link[2] as string;
  if (!/^https?:\/\/\S/i.test(url) || !URL.canParse(url))
    throw new ContentError(`${dirOf("post")}/${id}`, [
      `first ran: "${url}" isn't a web address (https://…)`,
    ]);
  return { source: link[1] as string, date, url };
};

/**
 * Stops on a media record whose folder holds no item: a record left behind, or one misnamed.
 *
 * @param kind The items' kind.
 * @param list The items read.
 * @param content The live records, and the page paths of the draft ones.
 * @param left The slugs of the drafts the build left out, which are no strays.
 * @throws ContentError, naming each record.
 */
export const checkStrays = (
  kind: "recipe" | "experiment",
  list: readonly { readonly slug: string }[],
  content: Pick<Content, "records" | "drafts">,
  left: ReadonlySet<string>,
): void => {
  const known = new Set([...list.map((item) => item.slug), ...left]);
  const issues = [...content.records.keys(), ...content.drafts].flatMap((path) => {
    const at = parseItemPath(path);
    return at?.kind === kind && !known.has(at.slug)
      ? [`${path}/media.yaml: no ${kind} "${at.slug}"`]
      : [];
  });
  if (issues.length) throw new ContentError(MEDIA_RECORDS, issues);
};
