// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Zod schemas for every content collection in `src/content/`. `src/content.config.ts` gives them to
 * Astro, and `files.ts` reads the same files for the scripts and tests that run outside Astro. The
 * schemas that use labels are built from `labels.yaml`, so a record with an unknown label fails.
 *
 * @module
 */

import { z } from "zod";
import { MEDIA_KEY, MEDIA_VERSION, PREVIEW_MAX_BYTES } from "@markurtz/media-contract/files";
import { parseLength } from "../project-units.ts";
import type { Amount } from "../recipe-units.ts";

/** The labels file: the only values filters may narrow by. */
export const labelsSchema = z.strictObject({
  orgs: z.array(z.string()).min(1),
  software: z.strictObject({
    kind: z.array(z.string()),
    status: z.array(z.string()),
    lang: z.array(z.string()),
  }),
  research: z.strictObject({ kind: z.array(z.string()), topic: z.array(z.string()) }),
  talks: z.strictObject({ kind: z.array(z.string()) }),
  projects: z.strictObject({
    sub: z.array(z.string()),
    tag: z.array(z.string()),
    badge: z.array(z.string()),
  }),
  studio: z.strictObject({ region: z.array(z.string()), kind: z.array(z.string()) }),
  /** Recipes: the courses the list groups by, in order, then methods and occasions, then diets. */
  recipes: z.strictObject({
    course: z.array(z.string()).min(1),
    tag: z.array(z.string()),
    diet: z.array(z.string()),
  }),
  posts: z.strictObject({ section: z.array(z.string()), sub: z.array(z.string()) }),
  /** The tags a photo or film may carry, by group. */
  media: z.strictObject({
    subject: z.array(z.string()),
    people: z.array(z.string()),
    theme: z.array(z.string()),
  }),
});

/** The tag groups, in the order they are listed. */
export const TAG_GROUPS = ["subject", "people", "theme"] as const;
/** One tag group. */
export type TagGroup = (typeof TAG_GROUPS)[number];

/** The parsed labels file. */
export type Labels = z.infer<typeof labelsSchema>;

/** A label that must be one of a list from `labels.yaml`. */
const oneOf = (list: readonly string[], what: string): z.ZodString =>
  z
    .string()
    .refine((v) => list.includes(v), {
      error: (issue) =>
        `unknown ${what} label "${String(issue.input)}"; add it to src/content/labels.yaml`,
    })
    // Names the list in src/content/README.md.
    .meta({ "x-labels": what });

const text = z.string().min(1);
/** A list item's priority in the timeline: 1 (the default), 2 or 3. */
const priority = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const year = z.number().int().min(1990).max(2100);
/** A date as YYYY-MM-DD. Astro reads YAML as 1.1, which turns a bare date into a Date: take it back. */
const isoDate = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD"),
);
const url = z.url({ protocol: /^https?$/ });
/** A paper this site hosts, by its path under public/: papers/<name>.pdf. */
export const HOSTED_PAPER = /^papers\/[\w-]+\.pdf$/;
const hostedPaper = z
  .string()
  .regex(HOSTED_PAPER, "an https url, or papers/<name>.pdf for a file in public/papers");
/** Where a record sits in its list: pages show records in this order, not in file order. */
const order = z.number().int().positive();

/** One title, with its own dates when the role had more than one. */
const titleSchema = z.strictObject({ title: text, when: text.optional() });

/** A Lab project's crafts. */
export const PROJECT_CRAFTS = ["woodworking", "3d-print", "metal", "electronics", "mixed"] as const;
/** How hard a Lab project is to make. */
export const PROJECT_LEVELS = ["beginner", "intermediate", "advanced"] as const;
/** What a Lab project's file is for, in the order its page lists them. */
export const PROJECT_FILE_ROLES = [
  "plans",
  "model",
  "print",
  "source",
  "cutlist",
  "template",
  "bom",
  "firmware",
  "other",
] as const;

/** The schemas that check labels, built from the labels file: one record each. */
export const schemasFor = (labels: Labels) => {
  const org = oneOf(labels.orgs, "org");
  const role = z.strictObject({
    order,
    id: text,
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
    /** What I did there, one line each, under the role on the timeline. */
    bullets: z.array(text).optional(),
    /** Records made there, by kind and id, shown as cards under the role. */
    built: z
      .array(z.strictObject({ kind: z.enum(["software", "research", "talk"]), id: text }))
      .optional(),
  });
  const school = z.strictObject({
    order,
    id: text.optional(),
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
  });
  const software = z
    .strictObject({
      order,
      id: text,
      /** The GitHub account it lives under: the card links to `github.com/<owner>/<name>`. */
      owner: text,
      /** The repository's name on GitHub. */
      name: text,
      desc: text,
      kind: oneOf(labels.software.kind, "software kind"),
      /** My part in it, such as Creator or Maintainer. */
      role: text,
      lang: oneOf(labels.software.lang, "language"),
      year,
      status: oneOf(labels.software.status, "software status"),
      tags: z.array(text),
      org,
      /** Its card's size, `f` or `s`. Kept for the card grid; the site doesn't read it yet. */
      size: z.enum(["f", "s"]),
      pin: z.boolean().optional(),
      /** Not open source: the card says "Not public" and links to `url` instead of GitHub. */
      closed: z.boolean().optional(),
      url: url.optional(),
      /**
       * Its logo: the name of its files in `src/assets/logos/` (`<logo>-light` and, if it has one,
       * `<logo>-dark`, as SVG or PNG), copied from its own repository. `none` for a project without one.
       */
      logo: text,
      /**
       * Where `mise run //apps/web:logos` copies the logo from: the address of the version for
       * light backgrounds, and of the one for dark ones if there is one. `keep` keeps only the
       * left part, that many pixels wide, for a logo whose mark sits beside its name.
       */
      logoFrom: z
        .strictObject({
          light: url,
          dark: url.optional(),
          keep: z.number().int().positive().optional(),
        })
        .optional(),
    })
    .refine((r) => !r.closed || Boolean(r.url), {
      error: "a closed-source project needs a url to link to",
    });
  const research = z.strictObject({
    order,
    id: text,
    kind: oneOf(labels.research.kind, "research kind"),
    pin: z.boolean().optional(),
    title: text,
    /** Its authors, as printed. */
    authors: text,
    venue: text,
    year,
    /** Its citations when Google Scholar has no count for it. */
    cites: z.number().int().nonnegative().optional(),
    /** Its paper, code and other links, each with a label. */
    links: z.array(z.strictObject({ label: text, url: z.union([url, hostedPaper]) })),
    tags: z.array(oneOf(labels.research.topic, "research topic")),
    org,
    /** One line on what came of it. Kept for later; the site doesn't show it yet. */
    result: text.optional(),
  });
  /** A talk: its recording (`yt`), its event page (`event`), or both. */
  const talk = z
    .strictObject({
      order,
      id: text,
      /** How large its card is in the timeline: 3 a whole row, 2 half or two thirds, 1 (the default) a third or half. */
      priority: priority.optional(),
      title: text,
      venue: text,
      year,
      /** The month, 1 to 12, when it is known: the card shows "Oct 2025" instead of "2025". */
      month: z.number().int().min(1).max(12).optional(),
      yt: text.optional(),
      /** Its picture when there's no recording yet, by key: a photo in src/assets/photos (`site/…`). */
      img: text.optional(),
      /** Its slides: a PDF the site serves, by its path, such as `papers/…pdf`. */
      slides: z
        .string()
        .regex(/^papers\/[a-z0-9-]+\.pdf$/)
        .optional(),
      /** Its event page. */
      event: url.optional(),
      /** What the event link is, for its label: an event page (the default), a session page, an
       * episode page or an event post. */
      eventKind: z.enum(["event", "session", "episode", "post"]).optional(),
      tags: z.array(oneOf(labels.talks.kind, "talk kind")).min(1),
      org,
    })
    .refine((k) => Boolean(k.yt ?? k.event ?? k.slides), {
      error: "a talk needs a video (yt), an event page (event) or slides",
    });
  const status = oneOf(labels.projects.badge, "project status").optional();
  const link = z.strictObject({ label: text, url }).optional();
  /** A project's build: how I made it and what came of it. */
  const buildView = z.strictObject({
    /** How I built it, in my words. */
    text: text.optional(),
    status,
    /** A result elsewhere, such as a video or a report. */
    link,
  });
  /** A project's design: plans or models to make it. */
  const designView = z.strictObject({
    /** What the design covers, in my words. */
    text: text.optional(),
    status,
    /** The plans: "soon" until the files are hosted, then where they are. */
    plans: z.union([z.literal("soon"), url]).optional(),
    link,
  });
  /** A project's code. */
  const codeView = z.strictObject({ text: text.optional(), status, link });
  /** A length the site can switch between inches and millimetres, such as 17-1/2 in or 450 mm. */
  const length = text.refine((v) => parseLength(v) !== undefined, {
    error: (i) => `"${String(i.input)}" isn't a length such as 48 in, 17-1/2 in or 450 mm`,
  });
  /** A license as its SPDX identifier or expression, such as CC-BY-4.0 or MIT OR Apache-2.0. */
  const spdx = z
    .string()
    .regex(
      /^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$/,
      "an SPDX license, such as CC-BY-4.0 or CERN-OHL-P-2.0",
    );
  /**
   * One Lab project, written as `<slug>.build`: YAML facts between `---` lines, then the steps in
   * Cooklang. The facts below; the steps mark materials with `@name{qty%unit}`, tools with
   * `#name{}`, waits with `~name{qty%unit}`, sections with `== Name ==` and tips with `>`.
   */
  const project = z
    .strictObject({
      order,
      title: text,
      desc: text,
      year,
      img: text.nullable(),
      /** Photos after its cover, in media.yaml; media:studio --project adds them. */
      photos: z.array(text).optional(),
      yt: text.optional(),
      tags: z.array(oneOf(labels.projects.tag, "project tag")),
      /** How large its card is in the timeline, as for Studio's albums. */
      priority: priority.optional(),
      /** How I built it. */
      build: buildView.optional(),
      /** Its plans or models. */
      design: designView.optional(),
      /** Its code. */
      code: codeView.optional(),
      /** A made-up project that shows the page's parts: its files need not exist. Never a real one. */
      sample: z.literal(true).optional(),
      /** The craft: woodworking, 3d-print, metal, electronics or mixed. */
      craft: z.enum(PROJECT_CRAFTS).optional(),
      /** How hard it is to make: beginner, intermediate or advanced. */
      difficulty: z.enum(PROJECT_LEVELS).optional(),
      /** What one build makes, such as "1 bench" or "1 set (12 holders)"; building N scales it. */
      makes: text.optional(),
      /** The units its amounts and lengths are written in, which the page starts from. */
      units: z.enum(["imperial", "metric"]).optional(),
      /** How long one build takes, such as "2 days" or "5 h 40 min" (HowTo totalTime). */
      "build time": text.optional(),
      /** What one build costs (HowTo estimatedCost). */
      cost: z
        .strictObject({
          amount: z.number().nonnegative(),
          /** Its ISO 4217 code; USD by default. */
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/, "a currency code such as USD")
            .default("USD"),
        })
        .optional(),
      /** Its outside size (OKH outer-dimensions): any of length, width, depth and height. */
      dims: z
        .strictObject({
          length: length.optional(),
          width: length.optional(),
          depth: length.optional(),
          height: length.optional(),
        })
        .refine((d) => Object.keys(d).length > 0, { error: "give at least one of its sizes" })
        .optional(),
      /**
       * Its licenses (OKH license), split as OSHWA does: hardware for its models and print files,
       * software for its firmware, docs for its plans. One SPDX id sets all three; each left out
       * keeps the site's default (`lab.license` in src/site.config.ts).
       */
      license: z
        .union([
          spdx,
          z.strictObject({
            hardware: spdx.optional(),
            software: spdx.optional(),
            docs: spdx.optional(),
          }),
        ])
        .optional(),
      /** Materials named without amounts, for a project whose steps aren't written yet. */
      materials: z.array(text).optional(),
      /** Tools named outside the steps, for a project whose steps aren't written yet. */
      tools: z.array(text).optional(),
      /** A 3D print's settings, as Printables and MakerWorld list them. */
      print: z
        .strictObject({
          printer: text.optional(),
          material: text.optional(),
          nozzle: text.optional(),
          layer: text.optional(),
          infill: text.optional(),
          walls: z.number().int().positive().optional(),
          supports: text.optional(),
          plates: z.number().int().positive().optional(),
          /** The slicer's estimate for every plate. */
          time: text.optional(),
          /** Filament for one build, such as "180 g"; building N scales it. */
          filament: text
            .regex(/^\d+(?:\.\d+)?\s*(?:g|kg)$/, "filament by weight, such as 180 g")
            .optional(),
        })
        .optional(),
      /**
       * The cut list, one part a row: part, count, length, width, thickness, material and an
       * optional note, such as `[leg, 4, 17 in, 2-1/2 in, 2-1/2 in, white oak]`.
       */
      cuts: z
        .array(
          z.tuple([
            text,
            z.number().int().positive(),
            length,
            length,
            length,
            text,
            text.optional(),
          ]),
        )
        .optional(),
      /**
       * Its downloads, in `public/lab/projects/<slug>/`: each file's role (plans, model, print,
       * source, cutlist, template, bom, firmware or other), its name there, and optionally a label,
       * the app it's for, a note and a license of its own.
       */
      files: z
        .array(
          z.strictObject({
            role: z.enum(PROJECT_FILE_ROLES),
            file: z
              .string()
              .regex(/^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/, "a file name in the project's folder")
              .refine((f) => !/\.(?:gcode|gco|bgcode)$/i.test(f), {
                error: "G-code fits one printer; attach the 3MF project and a STEP instead",
              }),
            label: text.optional(),
            app: text.optional(),
            note: text.optional(),
            license: spdx.optional(),
          }),
        )
        .optional(),
    })
    .refine((w) => Boolean(w.build ?? w.design ?? w.code), {
      error: "a project needs a build, a design or code",
    });
  const work = z.strictObject({
    order,
    slug: text,
    /** How large its card is in the timeline: 3 a whole row, 2 half or two thirds, 1 (the default) a third or half. */
    priority: priority.optional(),
    /** The part of the world, for the region filter. */
    region: oneOf(labels.studio.region, "studio region"),
    title: text,
    /** Where it was, in full. */
    place: text,
    /** A shorter place for cards, such as a country. */
    area: text.optional(),
    year,
    /** The card's year when the trip spans two, such as 2024–25. */
    shown: text.optional(),
    /** The trip's dates, such as "Aug 31–Sep 7, 2026". */
    dates: text,
    /** The camera, shown in the trip's facts. */
    camera: text,
    /** The lenses, shown in the trip's facts. */
    lenses: text.optional(),
    /** What the photos were edited in. */
    editor: text,
    /** An album of many trips: its description says "moments from {place}", not "my trip to". */
    manyTrips: z.boolean().optional(),
    /** One line on the trip, under the title. */
    moment: text,
    /** The trip in my words. */
    story: text,
    /** What kind of photos it holds. Kept for a filter; the site doesn't read it yet. */
    kinds: z.array(oneOf(labels.studio.kind, "studio kind")).min(1),
    /** Its photos' keys in media.yaml; none yet shows one coming-soon placeholder. */
    photos: z.array(text).default([]),
    /**
     * Photo numbers --prune removed, which media:studio never gives out again, so an address
     * never comes back for a different photo.
     */
    retired: z.array(z.number().int().positive()).optional(),
    /**
     * Where its photos were taken, from media:studio: each place's name, country and the pin of
     * its town (never a photo's own spot), with the keys of the photos taken there. An album with
     * no photos up yet has its place line looked up the same way, with no photos listed.
     */
    places: z
      .array(
        z.strictObject({
          name: text,
          country: text.optional(),
          pin: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
          photos: z.array(text),
        }),
      )
      .optional(),
    /** Its film: the key in media.yaml and its length. */
    film: z
      .strictObject({ key: text, dur: z.string().regex(/^\d+:\d{2}$/, "a length as m:ss") })
      .optional(),
    yt: text.optional(),
  });
  /** An external post's file (`src/content/posts/<yyyy-mm>-<slug>.yaml`): a link to the original. */
  const post = z
    .strictObject({
      title: text,
      date: isoDate,
      section: oneOf(labels.posts.section, "post section"),
      sub: oneOf(labels.posts.sub, "post sub-section"),
      /** Where it was published, such as a company blog. */
      source: text,
      url: url.optional(),
      /** No copy is left online: the post is listed with no link and an Archived label. */
      archived: z.boolean().optional(),
      /** Only the month is known: the date shows as "Mar 2021". */
      monthOnly: z.boolean().optional(),
      pin: z.boolean().optional(),
      excerpt: text.optional(),
      img: text.optional(),
      read: z.number().int().positive().optional(),
    })
    .refine((p) => Boolean(p.url) !== Boolean(p.archived), {
      error: "an external post needs a url, or archived: true (and no url) when no copy is online",
    });
  /** A hosted post's front matter (`src/content/posts/<yyyy-mm>-<slug>/index.mdx`). */
  const hosted = z.strictObject({
    title: text,
    date: isoDate,
    lang: z.literal("en"),
    section: oneOf(labels.posts.section, "post section"),
    sub: oneOf(labels.posts.sub, "post sub-section"),
    excerpt: text.optional(),
    img: text.optional(),
    read: z.number().int().positive().optional(),
    pin: z.boolean().optional(),
  });
  return {
    hosted,
    roles: role,
    education: school,
    software,
    research,
    talks: talk,
    projects: project,
    studio: work,
    posts: post,
  };
};

/** A link name inside a page: lower case, words joined by hyphens. */
const anchor = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** One thing in a toolkit group: its name, and what it is or why I use it. */
const toolkitItem = z.strictObject({ name: text, why: text.optional() });

/**
 * `toolkit.yaml`: Toolkit's sections, named after the site's own, each with cards that open to show
 * their groups. The page is built from this file alone, so new gear is a line in a group.
 */
export const toolkitSchema = z.strictObject({
  updated: text,
  sections: z
    .array(
      z.strictObject({
        /** The section's link, such as `lab` for `toolkit/#lab`. It never follows the name. */
        id: anchor,
        name: text,
        /** The site section whose drawing its cards borrow until they have their own. */
        art: text,
        cards: z
          .array(
            z.strictObject({
              /** The card's link, such as `lenses` for `toolkit/#lenses`; a link to it opens it. */
              id: anchor,
              name: text,
              /** One line on what's inside, shown on the closed card. */
              summary: text,
              /** The card's own drawing, once it has one; until then it shows its section's. */
              art: text.optional(),
              /** Hidden cards stay in the file but not on the page; the others share the row. */
              hidden: z.literal(true).optional(),
              /** Up to five groups, each a heading over its list. */
              groups: z
                .array(
                  z.strictObject({
                    name: text,
                    /** Gear I no longer use: the card's last group, in a quieter style. */
                    past: z.literal(true).optional(),
                    items: z.array(toolkitItem).min(1),
                  }),
                )
                .max(5),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});

/** `accessibility.yaml`: the accessibility statement's words. */
export const accessibilitySchema = z.strictObject({
  /** When the statement was last reviewed, shown in the page's header line. */
  reviewed: text,
  /** The opening paragraph. */
  lede: text,
  /** The standard the site aims for. */
  target: text,
  /** How the site is tested, one line each. */
  testing: z.array(text).min(1),
  /** What is known not to work yet, one line each. */
  limitations: z.array(text),
  /** How to report a problem. */
  report: text,
  /** The report button's words. */
  issue: text,
});

/** A capture time: ISO 8601 local time, with its offset when the photo records one. */
export const TAKEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2})?$/;

/** A media key: its folder on the media host, under a section. */
const mediaKey = z
  .string()
  .regex(MEDIA_KEY, "a folder under a section, such as studio/antarctica/01 or site/avatar");

/** What an uploaded file came from, so the helper can tell a changed file. */
const mediaSource = z.strictObject({
  /** The original's file name in the album's folder. */
  name: text,
  /** Its sha256, in hex. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "a sha256 in hex"),
});

/** What a reader and a reuser need to know about one image or film. */
const mediaFacts = {
  /** The first 8 hex characters of the source's sha256, in every file name. */
  version: z.string().regex(MEDIA_VERSION, "8 hex characters").optional(),
  /** What it was uploaded from. */
  source: mediaSource.optional(),
  /**
   * When it was taken: local time with its offset from the photo's EXIF, such as
   * `2024-12-28T09:25:01-03:00`. The media helper writes it; an album's days come from it.
   */
  taken: z
    .string()
    .regex(TAKEN, "local time with its offset, such as 2024-12-28T09:25:01-03:00")
    .optional(),
  /**
   * What it shows, who is in it and what it belongs to, each from its
   * list in labels.yaml. Stored and checked only in 0.1.0; nothing on the site shows them yet.
   */
  tags: z
    .strictObject({
      subject: z.array(text).optional(),
      people: z.array(text).optional(),
      theme: z.array(text).optional(),
    })
    .optional(),
  /** What it shows, for people who cannot see it. A page may give its own. */
  alt: text.optional(),
  /** Who made it. */
  credit: text.optional(),
  /** Its license, such as "All rights reserved" or "CC BY-NC 4.0". */
  license: text.optional(),
  /** A line shown under it where a page shows captions. */
  caption: text.optional(),
  /** The camera it was taken with, from its EXIF. */
  camera: text.optional(),
  /** The lens it was taken with, from its EXIF. */
  lens: text.optional(),
  /** The settings it was taken with: focal length in mm, f-number, shutter and ISO. */
  exposure: z
    .strictObject({
      focal: z.number().positive().optional(),
      aperture: z.number().positive().optional(),
      shutter: z
        .string()
        .regex(/^(?:1\/\d+|\d+(?:\.\d+)?s)$/, "a shutter time, such as 1/500 or 2s")
        .optional(),
      iso: z.number().int().positive().optional(),
    })
    .optional(),
  /** Its files keep their exact location (media:studio --keep-gps); every other one has none. */
  exactLocation: z.literal(true).optional(),
};

/** The bytes a base64 string decodes to. */
const base64Bytes = (b64: string): number =>
  Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/**
 * A photo's blurred preview: a tiny WebP as a data URI, which pages show behind the
 * photo while it loads. The media helper makes it.
 */
const preview = z
  .string()
  .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/, "a WebP data URI")
  .refine((uri) => base64Bytes(uri.slice(uri.indexOf(",") + 1)) <= PREVIEW_MAX_BYTES, {
    message: `at most ${PREVIEW_MAX_BYTES} bytes`,
  });

/** A real photo needs its blurred preview; the media helper writes it. */
const needsPreview = (
  m: { placeholder?: boolean | undefined; preview?: string | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (!m.placeholder && !m.preview)
    ctx.addIssue({
      code: "custom",
      path: ["preview"],
      message:
        "a preview for every photo that is not a placeholder: run mise run //tools/media:studio --previews",
    });
};

/** A real file needs its alt text and license; a placeholder has neither yet. */
const needsFacts = <
  T extends {
    placeholder?: boolean | undefined;
    alt?: string | undefined;
    license?: string | undefined;
  },
>(
  m: T,
  ctx: z.RefinementCtx,
): void => {
  if (m.placeholder) return;
  for (const key of ["alt", "license"] as const)
    if (!m[key])
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: `a ${key} for every file that is not a placeholder`,
      });
};

/**
 * `media.yaml`: every image and film, with its size, alt text, credit and license. A placeholder
 * has no file yet and shows its drawing from `src/assets/placeholders/` until its photo or film is uploaded.
 */
export const mediaSchema = z.strictObject({
  /** Every photo and picture. */
  images: z.array(
    z
      .strictObject({
        key: mediaKey,
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        widths: z.array(z.number().int().positive()).min(1),
        placeholder: z.boolean().optional(),
        /** The blurred preview pages show while the photo loads. */
        preview: preview.optional(),
        ...mediaFacts,
      })
      .superRefine(needsFacts)
      .superRefine(needsPreview),
  ),
  /** Every film. */
  films: z.array(
    z
      .strictObject({
        key: mediaKey,
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        placeholder: z.boolean().optional(),
        ...mediaFacts,
      })
      .superRefine(needsFacts),
  ),
});

/** A card that opens another page: a section on a hub page, or a door on Home. */
const pageCard = z.strictObject({
  name: text,
  path: z.string(),
  icon: text,
  /** A door's page art on Home. Hub pages' section cards have none (Mark, 2026-12-11). */
  art: text.optional(),
  desc: text,
  count: text.optional(),
});

/** A section's heading, its intro and its "see all" link's words. */
const sectionCopy = z.strictObject({
  title: text,
  intro: text.optional(),
  more: text.optional(),
});

/**
 * `src/content/pages/<lang>/<page>.md`: one page's words. The front matter holds the head and header
 * lines and the page's short copy; the body holds its prose, in Markdown.
 */
export const pageSchema = z.strictObject({
  title: text,
  /** The page's description for search results and link previews. */
  description: text.optional(),
  /** The small line above the title. */
  kicker: text.optional(),
  /** The paragraph under the title. */
  lede: text.optional(),
  /** The small line under the lede. */
  meta: text.optional(),
  /** The button under the header. */
  action: text.optional(),
  /** Cards that open other pages, in order. */
  cards: z.array(pageCard).optional(),
  /** Each section's heading, by section. */
  sections: z.record(z.string(), sectionCopy).optional(),
  /** The records a section shows, by section: ids, slugs or post titles. */
  picks: z.record(z.string(), z.array(text)).optional(),
  /** Rows of words, such as a table's, by name. */
  rows: z.record(z.string(), z.array(z.array(z.string()))).optional(),
  /** Any other short copy, by name. */
  strings: z.record(z.string(), z.string()).optional(),
});

/** One page's words. */
export type PageCopy = z.infer<typeof pageSchema>;

type Schemas = ReturnType<typeof schemasFor>;
/** One role in the experience timeline. */
export type Role = z.infer<Schemas["roles"]>;
/** One school. */
export type School = z.infer<Schemas["education"]>;
/** One repository. */
export type Repo = z.infer<Schemas["software"]>;
/** One paper or patent. */
export type Paper = z.infer<Schemas["research"]>;
/** One recorded talk. */
export type Talk = z.infer<Schemas["talks"]>;
/** A Lab project file's facts, as written at the top of its `.build` file. */
export type ProjectFacts = z.input<Schemas["projects"]>;
/** A Lab project's facts, checked. */
export type CheckedProjectFacts = z.output<Schemas["projects"]>;
/** A Lab project's craft. */
export type ProjectCraft = (typeof PROJECT_CRAFTS)[number];
/** How hard a Lab project is. */
export type ProjectLevel = (typeof PROJECT_LEVELS)[number];
/** What a Lab project's file is for. */
export type ProjectFileRole = (typeof PROJECT_FILE_ROLES)[number];

/** A project's three licenses, as SPDX ids. */
export interface ProjectLicense {
  readonly hardware: string;
  readonly software: string;
  readonly docs: string;
}

/** One download. */
export interface ProjectFile {
  readonly role: ProjectFileRole;
  /** Its name in the project's folder. */
  readonly file: string;
  /** Its path on the site, such as `lab/projects/<slug>/<file>`. */
  readonly path: string;
  /** Its format's short name, such as STEP, 3MF or PDF. */
  readonly format: string;
  /** Its MIME type, for structured data. */
  readonly mime: string;
  readonly label?: string | undefined;
  readonly app?: string | undefined;
  readonly note?: string | undefined;
  /** Its license: its own, or the project's for its role. */
  readonly license: string;
  /** Its size in bytes, when the file is there. */
  readonly bytes?: number | undefined;
}

/** One row of a cut list. Lengths are as written, in the project's units. */
export interface ProjectCut {
  readonly part: string;
  readonly count: number;
  readonly length: string;
  readonly width: string;
  readonly thickness: string;
  readonly material: string;
  readonly note?: string | undefined;
}

/** One material: from an `@` mark with its amount, or named in the facts without one. */
export interface ProjectMaterial {
  readonly name: string;
  readonly amount?: Amount | undefined;
  readonly words?: string | undefined;
  readonly note?: string | undefined;
  readonly optional: boolean;
}

/** One piece of a step's words: text, a material by its number, a tool or a wait. */
export type ProjectStepPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "material"; readonly index: number }
  | { readonly kind: "tool"; readonly name: string }
  | {
      readonly kind: "timer";
      readonly amount: Amount;
      readonly name?: string | undefined;
    };

/** A step, numbered through the project, or a tip between steps. */
export type ProjectItem =
  | { readonly kind: "step"; readonly n: number; readonly parts: readonly ProjectStepPart[] }
  | { readonly kind: "tip"; readonly text: string };

/** A named part of the steps, or all of them when there's one. */
export interface ProjectSection {
  readonly name?: string | undefined;
  readonly items: readonly ProjectItem[];
}

/** How to make a project: everything its `.build` file adds to the record. */
export interface ProjectMake {
  readonly sample: boolean;
  readonly craft?: ProjectCraft | undefined;
  readonly difficulty?: ProjectLevel | undefined;
  readonly makes?: string | undefined;
  readonly units: "imperial" | "metric";
  /** One build's time as written. */
  readonly time?: string | undefined;
  readonly cost?: { readonly amount: number; readonly currency: string } | undefined;
  readonly dims?:
    | {
        readonly length?: string | undefined;
        readonly width?: string | undefined;
        readonly depth?: string | undefined;
        readonly height?: string | undefined;
      }
    | undefined;
  readonly license: ProjectLicense;
  readonly print?: CheckedProjectFacts["print"];
  readonly cuts: readonly ProjectCut[];
  readonly files: readonly ProjectFile[];
  /** The steps' `@` materials in order, then the facts' named ones. */
  readonly materials: readonly ProjectMaterial[];
  /** The steps' `#` tools, then the facts' named ones, each once. */
  readonly tools: readonly string[];
  readonly sections: readonly ProjectSection[];
}

/** One Lab project as its file gives it: the shared facts, its parts, and how to make it. */
export type ProjectRecord = Omit<
  CheckedProjectFacts,
  | "sample"
  | "craft"
  | "difficulty"
  | "makes"
  | "units"
  | "build time"
  | "cost"
  | "dims"
  | "license"
  | "materials"
  | "tools"
  | "print"
  | "cuts"
  | "files"
> & {
  readonly slug: string;
  /** Left out by a test's own records; the loader always gives one. */
  readonly make?: ProjectMake | undefined;
};

/** A project's parts, in the order its page shows them. */
export const PROJECT_VIEWS = ["builds", "designs", "code"] as const;
/** One project part. */
export type ProjectView = (typeof PROJECT_VIEWS)[number];

/**
 * One Lab project as one of its parts shows it: the project's shared fields, then that part's own
 * text, status and link. `views` names every part the project has; `make` is how to make it.
 */
export interface Project {
  readonly order: number;
  readonly slug: string;
  readonly title: string;
  readonly desc: string;
  readonly year: number;
  readonly img: string | null;
  readonly photos?: readonly string[] | undefined;
  readonly yt?: string | undefined;
  readonly tags: readonly string[];
  readonly priority?: 1 | 2 | 3 | undefined;
  readonly sub: ProjectView;
  readonly views: readonly ProjectView[];
  readonly text?: string | undefined;
  readonly badge?: string | undefined;
  readonly ext?: { readonly label: string; readonly url: string } | undefined;
  readonly plans?: string | undefined;
  readonly make: ProjectMake;
}
/** One Studio work. */
export type Work = z.infer<Schemas["studio"]>;
/** An external post's file. */
export type ExternalPost = z.infer<Schemas["posts"]>;

/**
 * One post, hosted or external, in the merged list: newest first, with its place as its order. A
 * hosted post has its slug and no source or url.
 */
export type Post = Omit<ExternalPost, "source" | "url"> & {
  readonly source?: string | undefined;
  readonly url?: string | undefined;
  readonly archived?: boolean | undefined;
  readonly hosted?: boolean;
  readonly slug?: string;
  readonly order: number;
};

/** A hosted post's front matter. */
export type HostedPost = z.infer<Schemas["hosted"]>;
/** The kit page. */
export type Toolkit = z.infer<typeof toolkitSchema>;
/** The accessibility statement. */
export type Accessibility = z.infer<typeof accessibilitySchema>;
/** The media list. */
export type Media = z.infer<typeof mediaSchema>;
/** One image in the media list. */
export type Image = Media["images"][number];
/** One film in the media list. */
export type Film = Media["films"][number];

/** The record collections: a folder of one YAML file per record, except posts (one list). */
export const RECORDS = [
  "roles",
  "education",
  "software",
  "research",
  "talks",
  "projects",
  "studio",
  "posts",
] as const;

/** One record collection's name. */
export type RecordCollection = (typeof RECORDS)[number];

/** The single-document collections: one YAML file each. */
export const DOCUMENTS = ["labels", "toolkit", "accessibility", "media"] as const;

/** One single-document collection's name. */
export type DocumentCollection = (typeof DOCUMENTS)[number];
