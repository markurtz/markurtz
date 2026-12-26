// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery's page, as its folder's gallery.yaml lays it out: the short form every page
 * document uses (`top`, `covers` and `body` rows), read through the same reader the site uses, and
 * laid out by time unless `flow: written` says otherwise. The first text row is its intro.
 *
 * A gallery.yaml written before galleries took the short form holds the long one (`intro`,
 * `sections`, `blocks`, and `top` as a map). It is read as it is and changed only when it is
 * converted ({@link convertedOf}), whose result is checked to lay out the very same page.
 *
 * @module
 */

import { bodyIssues } from "@markurtz/content/rows";
import { galleryPageSchema, type PageLayout } from "@markurtz/content/schema";
import { readPage as readShort, writePage as writeShort } from "@markurtz/content/short";
import { type Flow, galleryKind } from "../site/clients/kind.ts";

/** The keys a gallery.yaml lays its page out with, in the order it writes them. */
export const LAYOUT_KEYS = ["flow", "top", "covers", "body", "rest"] as const;

/** The keys only the long form has. */
const LONG_KEYS = ["intro", "sections", "blocks"] as const;

/** The layout's own keys, as a gallery's page (and gallery.json) holds them. */
const PAGE_PARTS = ["top", "intro", "flow", "sections", "blocks", "rest"] as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a gallery.yaml holds its page in the long form, from before the short one. */
export const isLong = (raw: Readonly<Record<string, unknown>>): boolean =>
  LONG_KEYS.some((k) => raw[k] !== undefined) || isRecord(raw["top"]);

/** The flow a gallery.yaml names, time unless it says written. */
const flowOf = (raw: Readonly<Record<string, unknown>>): Flow =>
  raw["flow"] === "written" ? "written" : "time";

/** A layout with its keys picked out, in one order, for comparing. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonical)
    : isRecord(v)
      ? Object.fromEntries(
          Object.keys(v)
            .filter((k) => v[k] !== undefined)
            .toSorted()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;

/** Whether two layouts lay out the same page. */
export const sameLayout = (a: PageLayout, b: PageLayout): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** What a gallery.yaml's page reads as: its layout, or each thing wrong with it. */
export type LayoutRead =
  | { readonly layout: PageLayout; readonly problems?: undefined }
  | { readonly layout?: undefined; readonly problems: readonly string[] };

/** A layout checked by the gallery page's schema. */
const checked = (
  page: Record<string, unknown>,
  where = (p: readonly PropertyKey[]) => p,
): LayoutRead => {
  const read = galleryPageSchema.safeParse(
    Object.fromEntries(PAGE_PARTS.flatMap((k) => (page[k] === undefined ? [] : [[k, page[k]]]))),
  );
  return read.success
    ? { layout: read.data }
    : {
        problems: read.error.issues.map(
          (i) => `${where(i.path).join(".") || "the page"}: ${i.message}`,
        ),
      };
};

/**
 * The page a gallery.yaml lays out, in either form: the long one as written, the short one read
 * as every page document is.
 */
export const layoutOf = (raw: Readonly<Record<string, unknown>>): LayoutRead => {
  if (isLong(raw)) return checked(raw);
  const short = Object.fromEntries(
    (["top", "covers", "body", "rest"] as const).flatMap((k) =>
      raw[k] === undefined ? [] : [[k, raw[k]]],
    ),
  );
  const kind = galleryKind(flowOf(raw));
  const rows = bodyIssues(kind, Array.isArray(short["body"]) ? short["body"] : []);
  if (rows.length) return { problems: rows.map((r) => `body: ${r}`) };
  const read = readShort(short, kind.shape);
  if (read.issues.length)
    return { problems: read.issues.map((i) => `${i.path.join(".") || "the page"}: ${i.message}`) };
  return checked(read.page, read.where);
};

/** A layout as gallery.yaml's short keys: only those it needs. */
export const shortOf = (layout: PageLayout): Record<string, unknown> => {
  const short = writeShort(
    { ...layout } as Parameters<typeof writeShort>[0],
    galleryKind(layout.flow).shape,
    [],
  );
  return Object.fromEntries(
    LAYOUT_KEYS.flatMap((k) => {
      const v = k === "flow" ? (layout.flow === "written" ? "written" : undefined) : short[k];
      return v === undefined || (Array.isArray(v) && v.length === 0) ? [] : [[k, v]];
    }),
  );
};

/** What converting a layout to the short form gives: its keys, or why it can't be. */
export type Converted =
  | { readonly short: Record<string, unknown>; readonly problem?: undefined }
  | { readonly short?: undefined; readonly problem: string };

/**
 * A long layout in the short form, once that is read back as the very same page; else why not,
 * and nothing is to be written.
 */
export const convertedOf = (layout: PageLayout): Converted => {
  const short = shortOf(layout);
  const back = layoutOf(short);
  if (back.problems)
    return { problem: `the short form doesn't read back: ${back.problems.join("; ")}` };
  if (!sameLayout(back.layout, layout))
    return { problem: "the short form would lay out a different page" };
  return { short };
};
