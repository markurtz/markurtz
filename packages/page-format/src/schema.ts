// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page document: what an album, a client gallery, a project, a recipe or a post says about its
 * own page. Each page with a folder (`src/content/<page path>/`) keeps it in `page.yaml`, beside its
 * media record (`media.yaml`); a client gallery keeps the same document as JSON in its
 * `gallery.json`.
 *
 * A page document holds the shared keys (title, summary, date or span, priority, pin, draft,
 * tags), the page type's own keys, and its layout:
 *
 * - `top`: how the page opens (behind, film, side or plain) and its covers, one or more of its
 *   pictures or films by number; more than one cross-fade as a slideshow.
 * - `intro`: Markdown words under the top.
 * - `flow`: `time` (the default) lays the page out by when each picture was taken; `written` keeps
 *   the blocks in the order they are written, as a post does.
 * - `sections`: groups of pictures and films picked by a rule, in match order: a picture goes to
 *   the first section whose rule matches it. Where a section shows is worked out from what it
 *   holds, never stored.
 * - `blocks`: text, notes, places and (in written pages) runs of media, each tied to a picture or
 *   film, to the start or end of a section, or to a time.
 *
 * {@link pageSchema} builds the strict schema of one page type from its own keys. The checks that
 * need the media record or the site's pages are in `checks.ts`.
 *
 * @module
 */

import { z } from "zod";
import { PHOTO_ID } from "@markurtz/media-contract/gallery";
import { daySchema, firstDay } from "./dates.ts";

const text = z.string().trim().min(1);

/** An id inside a page: lower case, words joined by hyphens, such as `day-at-sea`. */
export const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Ids the layout gives its own rows: a day (`day-4`), a part of a gallery (`part-ceremony`). */
const RESERVED = /^(?:day-\d+|part-.*|rest)$/;

/** A section's or block's id. */
export const idSchema = z
  .string()
  .regex(ID, "lower case words joined by hyphens, such as day-at-sea")
  .refine((v) => !RESERVED.test(v), {
    error: (i) =>
      `"${String(i.input)}" is a name the layout uses itself (day-<n>, part-<name>, rest)`,
  });

/** A picture or film of the page: its file number in `media.yaml`, or a client photo's id. */
export const itemRefSchema = z.union([
  z.number().int().positive(),
  z.string().regex(PHOTO_ID, "a photo's id"),
]);

/** A picture or film of the page, by number or id. */
export type ItemRef = z.infer<typeof itemRefSchema>;

/** A local time without an offset, to the minute or second: `2024-12-28T09:25`. */
export const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

/** A time as YAML may give it: a Date for an unquoted value, read back as written (UTC). */
const localTime = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 19) : v),
  z.string().regex(LOCAL_TIME, "a local time, such as 2024-12-28T09:25"),
);

/** A day or a local time, for a rule's `from` and `to`. */
const dayOrTime = z.union([localTime, daySchema]);

/** How a page opens. */
export const LAYOUTS = ["behind", "film", "side", "plain"] as const;

/** How a page opens: the cover behind the title, a film, the cover beside it, or no cover. */
export type Layout = (typeof LAYOUTS)[number];

/** A page's top: its layout and covers. */
export const topSchema = z.strictObject({
  layout: z.enum(LAYOUTS).optional(),
  /** Its covers by number: the first is also its card's picture and its link preview. */
  covers: z.array(itemRefSchema).min(1).optional(),
});

/** What kind of media a rule or filter picks. */
export const MEDIA_KINDS = ["photo", "film"] as const;

/** A picture or a film. */
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Which pictures and films a section holds. Every part given must match. */
export const ruleSchema = z
  .strictObject({
    /** From this day or local time on. */
    from: dayOrTime.optional(),
    /** Up to the end of this day, or this local time. */
    to: dayOrTime.optional(),
    /** Taken in one of these towns, states or countries. */
    places: z.array(text).min(1).optional(),
    who: z.array(text).min(1).optional(),
    what: z.array(text).min(1).optional(),
    scene: z.array(text).min(1).optional(),
    /** Taken with one of these cameras, by the name its record gives. */
    camera: z.array(text).min(1).optional(),
    kind: z.enum(MEDIA_KINDS).optional(),
    /** These pictures and films, by number. */
    items: z.array(itemRefSchema).min(1).optional(),
  })
  .refine((r) => Object.keys(r).length > 0, { error: "a rule needs at least one part" });

/** Which pictures and films a section holds. */
export type Rule = z.infer<typeof ruleSchema>;

/** A section: a titled group of pictures and films the page pulls out of its days. */
export const sectionSchema = z.strictObject({
  id: idSchema,
  title: text.optional(),
  /** Its words, in Markdown. */
  text: text.optional(),
  rule: ruleSchema,
});

/** A section. */
export type Section = z.infer<typeof sectionSchema>;

/** Where a block sits. */
export const atSchema = z.union([
  /** Just before a picture or film (just after it when the page shows newest first). */
  z.strictObject({ before: itemRefSchema }),
  /** Just after a picture or film (just before it when the page shows newest first). */
  z.strictObject({ after: itemRefSchema }),
  /** First in a section, by its id. */
  z.strictObject({ start: idSchema }),
  /** Last in a section, by its id. */
  z.strictObject({ end: idSchema }),
  /** Among the pictures by time, for a block tied to no picture. */
  z.strictObject({ time: localTime }),
]);

/** Where a block sits. */
export type At = z.infer<typeof atSchema>;

/** How wide a block or picture is in the page's grid of three columns. */
export const widthSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** A width: 1, 2 or 3 columns. */
export type Width = z.infer<typeof widthSchema>;

/** The ways a place block can look. */
export const LOOKS = ["line", "route-line", "map-card", "route-map", "text-card"] as const;

/** How a place block looks. */
export type Look = (typeof LOOKS)[number];

/** A place added by hand: a town-level name and its pin, as latitude and longitude. */
export const handPlaceSchema = z.strictObject({
  name: text,
  country: text.optional(),
  pin: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
});

/** Where a place block's places come from. */
export const placesSchema = z.union([
  /** Every place the page's pictures were taken in. */
  z.literal("page"),
  /** The places of the pictures around the block. */
  z.literal("nearby"),
  /** The places of one section's pictures. */
  z.strictObject({ section: idSchema }),
  /** Places named by hand, each with its pin; two or more make a route. */
  z.array(handPlaceSchema).min(1),
]);

const blockBase = {
  id: idSchema,
  width: widthSchema.optional(),
  at: atSchema.optional(),
};

/** A block: words, a note, a place, or (in a written page) a run of pictures and films. */
export const blockSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...blockBase, type: z.literal("text"), text }),
  z.strictObject({ ...blockBase, type: z.literal("note"), text }),
  z.strictObject({
    ...blockBase,
    type: z.literal("place"),
    places: placesSchema,
    look: z.enum(LOOKS).default("line"),
  }),
  z.strictObject({
    ...blockBase,
    type: z.literal("media"),
    items: z.array(itemRefSchema).min(1),
    /** A line under them, in Markdown. */
    caption: text.optional(),
  }),
]);

/** A block. */
export type Block = z.output<typeof blockSchema>;
/** A block as written. */
export type BlockInput = z.input<typeof blockSchema>;

/** The ways a page lays its media out. */
export const FLOWS = ["time", "written"] as const;

/** By time taken, or as written. */
export type Flow = (typeof FLOWS)[number];

/** The layout keys every page document has. */
export const layoutShape = {
  top: topSchema.optional(),
  /** Words under the top, in Markdown. */
  intro: text.optional(),
  flow: z.enum(FLOWS).default("time"),
  sections: z.array(sectionSchema).default([]),
  blocks: z.array(blockSchema).default([]),
};

/** A page's priority: how large its card is in its list, 1 (the default), 2 or 3. */
const priority = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** The shared keys of every page with a folder. */
export const sharedShape = {
  title: text,
  /** One line on it, under the title and in its card. */
  summary: text.optional(),
  /** When it was, or began: a year, month or day. */
  date: daySchema,
  /** When it ended, for a span. */
  until: daySchema.optional(),
  priority: priority.optional(),
  /** Kept at the top of its list. */
  pin: z.literal(true).optional(),
  /** Left out of every page while set. */
  draft: z.literal(true).optional(),
  tags: z.array(text).optional(),
};

/** The problems with a layout that the document alone shows: ids, `at`s and dates. */
const layoutIssues = (
  doc: {
    readonly date?: string | undefined;
    readonly until?: string | undefined;
    readonly flow: Flow;
    readonly sections: readonly Section[];
    readonly blocks: readonly Block[];
  },
  ctx: z.RefinementCtx,
): void => {
  const seen = new Set<string>();
  const ids = [
    ...doc.sections.map((s, i) => ({ id: s.id, path: ["sections", i, "id"] })),
    ...doc.blocks.map((b, i) => ({ id: b.id, path: ["blocks", i, "id"] })),
  ];
  for (const { id, path } of ids) {
    if (seen.has(id)) ctx.addIssue({ code: "custom", path, message: `"${id}" is used twice` });
    seen.add(id);
  }
  const sections = new Set(doc.sections.map((s) => s.id));
  doc.blocks.forEach((b, i) => {
    const at = b.at;
    const section = at && ("start" in at ? at.start : "end" in at ? at.end : undefined);
    if (section !== undefined && !sections.has(section))
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i, "at"],
        message: `block "${b.id}": there is no section "${section}"`,
      });
    if (b.type === "place" && typeof b.places === "object" && "section" in b.places)
      if (!sections.has(b.places.section))
        ctx.addIssue({
          code: "custom",
          path: ["blocks", i, "places"],
          message: `block "${b.id}": there is no section "${b.places.section}"`,
        });
    if (b.type === "place" && Array.isArray(b.places))
      b.places.forEach((p, j) => {
        if (!p.pin)
          ctx.addIssue({
            code: "custom",
            path: ["blocks", i, "places", j, "pin"],
            message: `block "${b.id}": the place "${p.name}" needs its pin`,
          });
      });
    if (doc.flow === "time" && !at && b.type !== "media")
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i, "at"],
        message: `block "${b.id}": a page laid out by time needs each block's at`,
      });
    if (doc.flow === "time" && b.type === "media")
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i, "type"],
        message: `block "${b.id}": runs of media are for written pages; a page laid out by time shows every picture already`,
      });
  });
  if (doc.date && doc.until && firstDay(doc.until) < firstDay(doc.date))
    ctx.addIssue({ code: "custom", path: ["until"], message: "until is before date" });
};

/**
 * One page type's strict schema: the shared keys, its own keys, and the layout.
 *
 * @param own The page type's own keys.
 */
export const pageSchema = <T extends z.ZodRawShape>(own: T) =>
  z.strictObject({ ...sharedShape, ...own, ...layoutShape }).superRefine((doc, ctx) => {
    layoutIssues(doc as Parameters<typeof layoutIssues>[0], ctx);
  });

/**
 * Any page document, its own keys left as they are: for tools that edit only the shared keys
 * and the layout, such as the media app, and keep the rest as written.
 */
export const anyPageSchema = z
  .looseObject({ ...sharedShape, ...layoutShape })
  .superRefine((doc, ctx) => layoutIssues(doc, ctx));

/** Any page document, checked. */
export type AnyPage = z.output<typeof anyPageSchema>;

/**
 * A client gallery's page document, kept in its `gallery.json`: the layout only, its photos named
 * by id. The gallery's title, date and place stay the gallery's own.
 */
export const galleryPageSchema = z
  .strictObject(layoutShape)
  .superRefine((doc, ctx) => layoutIssues(doc, ctx));

/** A client gallery's page document. */
export type GalleryPage = z.output<typeof galleryPageSchema>;

/** The layout part of any page document, as compose() reads it. */
export type PageLayout = Pick<GalleryPage, "top" | "intro" | "flow" | "sections" | "blocks">;
