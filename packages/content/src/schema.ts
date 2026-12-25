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
import { DAY, firstDay, lastDay, LOCAL_TIME, realDay, wallTime } from "./dates.ts";

export { LOCAL_TIME };

/** A Date as UTC ISO text, or undefined for one that holds no time (an invalid Date). */
const isoOf = (v: Date): string | undefined =>
  Number.isNaN(v.getTime()) ? undefined : v.toISOString();

/** What a date that has the shape of a day but no such day on the calendar is told. */
const NO_SUCH_DAY = { error: "a day the calendar has, such as 2024-02-29" };

/**
 * A date key's schema: the text as written, with YAML's reading of it taken back (a Date for an
 * unquoted day, a number for an unquoted year), held to a pattern and to the calendar. Every date
 * a page writes is built from it, so none passes a day that doesn't exist.
 *
 * @param takes What the key takes, in words, for the forms that read the schema.
 */
export const dateOf = (pattern: RegExp, message: string, takes?: string) => {
  // One message a date: its shape first, and the calendar only for one that has the shape.
  const day = z
    .string()
    .regex(pattern, message)
    .refine((value) => !pattern.test(value) || realDay(value), NO_SUCH_DAY);
  return z.preprocess(
    (v) => (v instanceof Date ? isoOf(v)?.slice(0, 10) : typeof v === "number" ? String(v) : v),
    takes === undefined ? day : day.meta({ "x-takes": takes }),
  );
};

/** A page's date as written: YYYY, YYYY-MM or YYYY-MM-DD. */
export const daySchema = dateOf(DAY, "a year, month or day, such as 2019, 2017-06 or 2024-12-23");

const text = z.string().trim().min(1);

/** An id inside a page: lower case, words joined by hyphens, such as `day-at-sea`. */
export const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Ids the layout gives its own rows: a day (`day-4`), a part of a gallery (`part-ceremony`). */
const RESERVED = /^(?:day-\d+|part-.*|lead|rest)$/;

/** A section's or block's id. */
export const idSchema = z
  .string()
  .regex(ID, "lower case words joined by hyphens, such as day-at-sea")
  .refine((v) => !RESERVED.test(v), {
    error: (i) =>
      `"${String(i.input)}" is a name the layout uses itself (day-<n>, part-<name>, lead, rest)`,
  });

/** A picture or film of the page: its file number in `media.yaml`, or a client photo's id. */
export const itemRefSchema = z.union([
  z.number().int().positive(),
  z.string().regex(PHOTO_ID, "a photo's id"),
]);

/** A picture or film of the page, by number or id. */
export type ItemRef = z.infer<typeof itemRefSchema>;

/**
 * A picture's fingerprint, the sha256 of its pixels in hex: an album's or project's page names a
 * picture by it until the picture is sent and has its number, which takes its place.
 */
export const FINGERPRINT = /^[0-9a-f]{64}$/;

/** Whether a reference names a picture by its fingerprint, waiting for its number. */
export const isFingerprint = (ref: ItemRef): ref is string =>
  typeof ref === "string" && FINGERPRINT.test(ref);

/** A time as YAML may give it: a Date for an unquoted value, read back as written (UTC). */
const localTime = z.preprocess(
  (v) => (v instanceof Date ? isoOf(v)?.slice(0, 19) : v),
  z
    .string()
    .regex(LOCAL_TIME, "a local time, such as 2024-12-28T09:25")
    .refine(realDay, NO_SUCH_DAY),
);

/**
 * A day or a local time, for a rule's `from` and `to`. A YAML reader that reads dates gives a bare
 * day as a Date at midnight: that is the day, not its first second, so `to: 2024-12-28` keeps the
 * whole 28th whichever reader read it.
 */
const dayOrTime = z.preprocess(
  (v) => {
    if (!(v instanceof Date)) return typeof v === "number" ? String(v) : v;
    const iso = isoOf(v);
    return iso?.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso?.slice(0, 19);
  },
  z
    .union([z.string().regex(LOCAL_TIME), z.string().regex(DAY)], {
      error: "a day or a local time, such as 2024-12-28 or 2024-12-28T09:25",
    })
    .refine(realDay, NO_SUCH_DAY),
);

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

/**
 * Which pictures and films a section holds: those every part given besides `items` matches, and
 * the ones `items` picks by hand on top of them.
 */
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
    /** These pictures and films too, by number, whatever the other parts say. */
    items: z.array(itemRefSchema).min(1).optional(),
  })
  .refine((r) => Object.keys(r).length > 0, { error: "a rule needs at least one part" });

/** Which pictures and films a section holds. */
export type Rule = z.infer<typeof ruleSchema>;

/**
 * How a section's pictures sit on the page: in the page's grid (the default), in one row that
 * scrolls, each the page's full width, or under a map of where they were taken.
 */
export const SECTION_LOOKS = ["grid", "row", "wide", "map"] as const;

/** How a section's pictures sit. */
export type SectionLook = (typeof SECTION_LOOKS)[number];

/**
 * A section: in a page laid out by time, a titled group of pictures and films its rule pulls out
 * of their days; in a written page, a heading and words, holding the blocks written into it and
 * the pictures it picks by hand.
 */
export const sectionSchema = z.strictObject({
  id: idSchema,
  title: text.optional(),
  /** Its words, in Markdown. */
  text: text.optional(),
  /**
   * Which pictures and films it holds: needed in a page laid out by time; in a written one, only
   * the pictures it picks by hand (`items`).
   */
  rule: ruleSchema.optional(),
  look: z.enum(SECTION_LOOKS).optional(),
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

/** The looks that draw a map, so each place added by hand needs its pin. */
export const MAP_LOOKS: ReadonlySet<Look> = new Set(["map-card", "route-map"]);

/**
 * A place added by hand: a town-level name and its pin, as latitude and longitude. The pin may be
 * left out unless the block draws a map (MAP_LOOKS): then the place shows by its name alone.
 */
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

/** A page's address inside the site, such as `/professional/software/guidellm`, or `/` for Home. */
export const ADDRESS = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;

/** A page's address. */
export const addressSchema = z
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
export const cardsBlockSchema = z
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
export const gearItemSchema = z.strictObject({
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
export const gearBlockSchema = z.strictObject({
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

/** The companion files a page may show in its body, by the name before `.cook`. */
export const COOK_FILES = ["recipe", "guide"] as const;

/** Where a page's Cooklang file (`recipe.cook` or `guide.cook`) shows; left out, it shows first. */
export const cookBlockSchema = z.strictObject({
  ...blockBase,
  type: z.literal("cook"),
  file: z.enum(COOK_FILES),
});

/**
 * A block of a site page: the blocks every page takes, and the site's own: other pages as cards,
 * a run of gear, and where a Cooklang file shows. A client gallery takes only {@link blockSchema}'s.
 */
export const pageBlockSchema = z.discriminatedUnion("type", [
  ...blockSchema.options,
  cardsBlockSchema,
  gearBlockSchema,
  cookBlockSchema,
]);

/** A block. */
export type Block = z.output<typeof pageBlockSchema>;
/** A block as written. */
export type BlockInput = z.input<typeof pageBlockSchema>;
/** A block a client gallery takes. */
export type GalleryBlock = z.output<typeof blockSchema>;

/** The ways a page lays its media out. */
export const FLOWS = ["time", "written"] as const;

/** By time taken, or as written. */
export type Flow = (typeof FLOWS)[number];

/**
 * The layout keys every page document has, with the blocks it takes. `rest` set to `hidden` leaves
 * the pictures and films no section takes (the body's closing Everything else) off the page's body.
 */
const layoutWith = <B extends z.ZodType>(block: B) => ({
  top: topSchema.optional(),
  /** Words under the top, in Markdown. */
  intro: text.optional(),
  flow: z.enum(FLOWS).default("time"),
  sections: z.array(sectionSchema).default([]),
  blocks: z.array(block).default([]),
  rest: z.literal("hidden").optional(),
});

/** The layout keys every site page document has. */
export const layoutShape = layoutWith(pageBlockSchema);

/** The layout keys of a client gallery's page: the blocks every page takes, and no site blocks. */
const galleryLayoutShape = layoutWith(blockSchema);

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
    readonly top?: z.output<typeof topSchema> | undefined;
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
    // A section with the map look shows a map of its own, under its id with -map after it.
    ...doc.sections.flatMap((s, i) =>
      s.look === "map" ? [{ id: `${s.id}-map`, path: ["sections", i, "look"] }] : [],
    ),
    ...doc.blocks.map((b, i) => ({ id: b.id, path: ["blocks", i, "id"] })),
  ];
  for (const { id, path } of ids) {
    if (seen.has(id)) ctx.addIssue({ code: "custom", path, message: `"${id}" is used twice` });
    seen.add(id);
  }
  const sections = new Set(doc.sections.map((s) => s.id));
  doc.sections.forEach((s, i) => {
    if (doc.flow === "time" && !s.rule)
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "rule"],
        message: `section "${s.id}": a page laid out by time needs each section's rule`,
      });
    const ruled = Object.keys(s.rule ?? {}).filter((k) => k !== "items");
    if (doc.flow === "written" && ruled.length > 0)
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "rule", ruled[0] as string],
        message: `section "${s.id}": a written page's sections hold what is written into them and the pictures they pick by hand (items), so they take no other rule`,
      });
    const { from, to } = s.rule ?? {};
    if (from !== undefined && to !== undefined) {
      // To the second on both sides, so 10:00 and 10:00:00 are the same moment.
      const start = from.includes("T") ? wallTime(from) : firstDay(from);
      const end = to.includes("T") ? wallTime(to) : `${lastDay(to)}T99`;
      if (end < start)
        ctx.addIssue({
          code: "custom",
          path: ["sections", i, "rule", "to"],
          message: `section "${s.id}": its rule ends before it starts`,
        });
    }
  });
  const covers = doc.top?.covers ?? [];
  if (new Set(covers).size !== covers.length)
    ctx.addIssue({ code: "custom", path: ["top", "covers"], message: "a cover is named twice" });
  const inRuns = new Set<ItemRef>();
  // In a written page, blocks with no place lead the page, so they come before any in a section.
  let inSection: string | undefined;
  doc.blocks.forEach((b, i) => {
    if (b.type === "media")
      for (const ref of b.items) {
        if (inRuns.has(ref))
          ctx.addIssue({
            code: "custom",
            path: ["blocks", i, "items"],
            message: `block "${b.id}": ${ref} is in another run of media already`,
          });
        inRuns.add(ref);
      }
    if (doc.flow === "written" && b.at && !("start" in b.at || "end" in b.at))
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i, "at"],
        message: `block "${b.id}": a written page's blocks sit in order, or at the start or end of a section`,
      });
    if (doc.flow !== "written") return;
    if (b.at && ("start" in b.at || "end" in b.at)) inSection ??= b.id;
    else if (!b.at && inSection !== undefined)
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i],
        message: `block "${b.id}": it has no place but follows block "${inSection}" in a section, and blocks with no place lead the page: move it up, or put it at the start or end of a section`,
      });
  });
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
    // A map needs each place's pin; a line or a card names a place with none.
    if (b.type === "place" && Array.isArray(b.places) && MAP_LOOKS.has(b.look))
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
        message:
          "a page laid out by time places each row: under a section, or by after, before or time",
      });
    if (doc.flow === "time" && b.type === "media")
      ctx.addIssue({
        code: "custom",
        path: ["blocks", i, "type"],
        message:
          "a run of media is for a page laid out as written; a page laid out by time shows every picture already",
      });
  });
  // A span is backwards only when it ends before it starts: a year until a month in it, or a month
  // until the year it's in, still holds days.
  if (doc.date && doc.until && lastDay(doc.until) < firstDay(doc.date))
    ctx.addIssue({ code: "custom", path: ["until"], message: "until is before date" });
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

/**
 * Any page document, its own keys left as they are: for tools that edit only the shared keys
 * and the layout, such as the Site manager, and keep the rest as written.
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
  .strictObject(galleryLayoutShape)
  .superRefine((doc, ctx) => layoutIssues(doc, ctx));

/** A client gallery's page document. */
export type GalleryPage = z.output<typeof galleryPageSchema>;

/** The layout part of any page document, as compose() reads it: a client gallery's, or a site page's. */
export type PageLayout = Pick<GalleryPage, "top" | "intro" | "flow" | "sections" | "rest"> & {
  readonly blocks: readonly Block[];
};
