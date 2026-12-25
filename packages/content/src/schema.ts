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
import { COOK_FILES } from "./constants.ts";
import {
  blockBase,
  blockSchema,
  daySchema,
  layoutIssues,
  layoutWith,
  text,
} from "./gallery-schema.ts";

export { COOK_FILES };
export {
  atSchema,
  blockSchema,
  dateOf,
  daySchema,
  FINGERPRINT,
  galleryPageSchema,
  ID,
  idSchema,
  isFingerprint,
  itemRefSchema,
  LAYOUTS,
  LOOKS,
  MAP_LOOKS,
  placesSchema,
  ruleSchema,
  sectionSchema,
  widthSchema,
  type At,
  type Flow,
  type GalleryBlock,
  type GalleryPage,
  type ItemRef,
  type Layout,
  type Look,
  type MediaKind,
  type PageLayout,
  type Rule,
  type Section,
  type SectionLook,
  type Width,
} from "./gallery-schema.ts";

/** A page's address inside the site, such as `/professional/software/guidellm`, or `/` for Home. */
export const ADDRESS = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;

/** A page's address. */
const addressSchema = z
  .string()
  .regex(ADDRESS, "a page's address, such as /professional/software/guidellm or /");

/** A label's value, or several, that a cards block narrows by; or whether a yes-or-no fact is set. */
const whereValue = z.union([text, z.array(text).min(1), z.boolean()]);

/**
 * A run of other pages as the site's cards: picked by hand (`pick`, in order, each with its own
 * line when it is worded differently from that page's summary), or every entry of a kind (`from`),
 * narrowed by labels (`where`) and cut to a count (`limit`). `filters` names the labels a list
 * page filters by, and `more` is a link under the cards, in Markdown.
 */
const cardsBlockSchema = z
  .strictObject({
    ...blockBase,
    type: z.literal("cards"),
    pick: z
      .array(z.strictObject({ path: addressSchema, text: text.optional() }))
      .min(1)
      .optional(),
    from: text.optional(),
    filters: z.array(text).min(1).optional(),
    where: z.record(text, whereValue).optional(),
    limit: z.number().int().positive().optional(),
    more: text.optional(),
  })
  .refine((b) => Boolean(b.pick) !== Boolean(b.from), {
    error: "a cards block picks pages by hand or takes every entry of a kind, not both",
  })
  .refine((b) => !b.pick || (!b.filters && !b.where && b.limit === undefined), {
    error: "filters, where and limit narrow a kind's entries: a hand-picked run takes none",
  });

/** One thing in a run of gear: its name, why I use it, and other names its photos give it. */
const gearItemSchema = z.strictObject({
  name: text,
  why: text.optional(),
  /** Other names a camera or program writes into its photos, so they find it here. */
  exif: z.array(text).min(1).optional(),
});

/** One thing in a run of gear. */
export type GearItem = z.output<typeof gearItemSchema>;

/**
 * A run of gear, as Toolkit shows it: a kind of gear (`name`, such as Cameras) with one line on
 * it, its groups of gear in use, and the gear I no longer use.
 */
const gearBlockSchema = z.strictObject({
  ...blockBase,
  type: z.literal("gear"),
  name: text,
  summary: text,
  /** Kept in the file, not shown on the page. */
  hidden: z.literal(true).optional(),
  /** Up to five sub-groups, each a small label over its things; a hidden one may have none yet. */
  groups: z
    .array(z.strictObject({ name: text, items: z.array(gearItemSchema).min(1) }))
    .max(5)
    .default([]),
  past: z.array(gearItemSchema).min(1).optional(),
});

/** Where a page's Cooklang file (`recipe.cook` or `guide.cook`) shows; left out, it shows first. */
const cookBlockSchema = z.strictObject({
  ...blockBase,
  type: z.literal("cook"),
  file: z.enum(COOK_FILES),
});

/**
 * A block of a site page: the blocks every page takes, and the site's own: other pages as cards,
 * a run of gear, and where a Cooklang file shows. A client gallery takes only {@link blockSchema}'s.
 */
const pageBlockSchema = z.discriminatedUnion("type", [
  ...blockSchema.options,
  cardsBlockSchema,
  gearBlockSchema,
  cookBlockSchema,
]);

/** A block. */
export type Block = z.output<typeof pageBlockSchema>;
/** A block as written. */
export type BlockInput = z.input<typeof pageBlockSchema>;
/** The layout keys every site page document has. */
export const layoutShape = layoutWith(pageBlockSchema);

/** A page's priority: how large its card is in its list, 1 (the default), 2 or 3. */
const priority = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** The shared keys of every page with a folder. */
const sharedShape = {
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

/**
 * One page type's strict schema: the shared keys, its own keys, and the layout.
 *
 * @param own The page type's own keys; one named as a shared or layout key narrows it (a post's
 *   date is a day, its flow written).
 */
export const pageSchema = <T extends z.ZodRawShape>(own: T) =>
  z
    .strictObject({ ...sharedShape, ...layoutShape, ...own } as Omit<
      typeof sharedShape & typeof layoutShape,
      keyof T
    > &
      T)
    .superRefine((doc, ctx) => {
      layoutIssues(doc as Parameters<typeof layoutIssues>[0], ctx);
    });
