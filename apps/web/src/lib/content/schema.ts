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
  /** Projects: their parts; their types, in the order the By type sort lists them; tags; badges. */
  projects: z.strictObject({
    sub: z.array(z.string()),
    type: z.array(z.string()).min(1),
    tag: z.array(z.string()),
    badge: z.array(z.string()),
  }),
  studio: z.strictObject({ region: z.array(z.string()), kind: z.array(z.string()) }),
  /**
   * Recipes: the courses the list groups by, in order; the groups within a course (what a recipe is
   * made of), in order; then methods and occasions, then diets.
   */
  recipes: z.strictObject({
    course: z.array(z.string()).min(1),
    group: z.array(z.string()).default([]),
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
      /** Its main language. Left out for a project that isn't code, such as model releases. */
      lang: oneOf(labels.software.lang, "language").optional(),
      year,
      status: oneOf(labels.software.status, "software status"),
      /**
       * Its GitHub stars when last counted, for the Most stars sort; a deploy fetches the current
       * count. Left out for a project not on GitHub.
       */
      stars: z.number().int().nonnegative().optional(),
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
  /**
   * A project's build: how I made it and what came of it. Its words are the file's body, not a
   * field.
   */
  const buildView = z.strictObject({
    /** Where it stands, shown as a badge; Done when it isn't given. */
    status,
    /** What it's made of, as shown, such as "SPF lumber, refinished". */
    materials: text.optional(),
    /** How long it took, as shown, such as "2 weekends". */
    time: text.optional(),
    /** What I made it with, as shown, such as "Table saw, miter saw and drill". */
    tools: text.optional(),
    /** Its size, as shown, such as "72 × 36 × 30 in". */
    dims: text.optional(),
    /** What it cost, as shown, such as "About $300". */
    cost: text.optional(),
    /** A result elsewhere, such as a video or a report: its button's label and address. */
    link,
  });
  /** A project's design: plans or models to make it. */
  const designView = z.strictObject({
    /** Where the design stands, shown as a badge. */
    status,
    /** The plans: "soon" until the files are hosted, then where they are. */
    plans: z.union([z.literal("soon"), url]).optional(),
    /** What the files are, such as "PDF · 14 pages". */
    files: text.optional(),
    /** The design elsewhere, such as a model on Printables: its button's label and address. */
    link,
  });
  /** A project's code. */
  const codeView = z.strictObject({
    /** Where the code stands, shown as a badge. */
    status,
    /** The code elsewhere, such as its repository: its button's label and address. */
    link,
  });
  /**
   * One Lab project, written as `<slug>.md` for the page lab/projects/<slug>/: these facts as front
   * matter between `---` lines, then its words in Markdown, with a further part's words under `##
   * The plans` or `## The code`.
   *
   * Its build, design and code are its parts, each there when its block is, even as `{}`: its page
   * leads with the first it has, in that order, and shows the others below. The body before any
   * `## ` heading is the first part's words, which the page heads with "How I built it", "The plans"
   * or "The code"; each later part with words starts at its own heading, in part order, and no other
   * `## ` heading may appear. The page puts each part's link and the plans after the words.
   */
  const project = z
    .strictObject({
      order,
      title: text,
      desc: text,
      year,
      /** Its cover picture's key in media.yaml, or null for the grid drawing. */
      img: text.nullable(),
      /** Photos after its cover, in media.yaml; media:studio --project adds them. */
      photos: z.array(text).optional(),
      /** Photo numbers media:studio --prune removed, which it never gives out again. */
      retired: z.array(z.number().int().positive()).optional(),
      yt: text.optional(),
      /** What kind of making it is, for the By type sort: woodworking, 3D printing, electronics. */
      type: oneOf(labels.projects.type, "project type"),
      tags: z.array(oneOf(labels.projects.tag, "project tag")),
      /** How large its card is in the timeline, as for Studio's albums; Home shows level 3 first. */
      priority: priority.optional(),
      /** The gear it was made with, by its names in toolkit.yaml: its page links to them there. */
      gear: z.array(text).default([]),
      /**
       * How I built it, its words in the body: `status` (a project status label; Done when left
       * out), `materials`, `time`, `tools`, `dims` and `cost` (text, shown as written) and `link`
       * (`label` and `url`, a button). `{}` for a build with no facts.
       */
      build: buildView.optional(),
      /**
       * Its plans or models: `status`, `plans` (`soon` until the files are hosted, then their
       * address), `files` (text such as "PDF · 14 pages") and `link`.
       */
      design: designView.optional(),
      /** Its code: `status` and `link`. */
      code: codeView.optional(),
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
     * its town (never a photo's own spot), with the keys of the photos taken there. Only the
     * upload writes it, so an album with no photos up yet has none.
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
      /** Blog's other lists: a visual guide (explainers) or a short thing learned (notes). */
      list: z.enum(["explainers", "notes"]).optional(),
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
    /** Blog's other lists: a visual guide (explainers) or a short thing learned (notes). */
    list: z.enum(["explainers", "notes"]).optional(),
    /**
     * Where a post brought over from elsewhere first ran: the post says so and links there. While
     * `url` is set, search engines are pointed at the original; remove it if the original goes.
     */
    firstRan: z.strictObject({ source: text, date: isoDate, url: url.optional() }).optional(),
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
   * What it shows, who is in it and what it belongs to, each from its list in labels.yaml. A
   * photo's page shows its tags, and Studio's tag filter offers a tag once enough photos carry it
   * (src/lib/tags.ts).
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

/** A card that opens another page: a door on Home. */
const pageCard = z.strictObject({
  name: text,
  path: z.string(),
  icon: text,
  /** The door's page art. */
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
/** A Lab project file's front matter, checked. */
export type ProjectFacts = z.infer<Schemas["projects"]>;
/** One Lab project as its file gives it: its front matter, its slug (the file's name) and its body. */
export type ProjectRecord = ProjectFacts & {
  readonly slug: string;
  /** Its words in Markdown; left out, it has none. */
  readonly body?: string | undefined;
};

/** A project's parts, in the order its page shows them. */
export const PROJECT_VIEWS = ["builds", "designs", "code"] as const;
/** One project part. */
export type ProjectView = (typeof PROJECT_VIEWS)[number];

/**
 * One Lab project as one of its parts shows it: the project's shared fields, then that part's own
 * text, status and facts. `views` names every part the project has.
 */
export interface Project {
  readonly order: number;
  readonly slug: string;
  readonly title: string;
  readonly desc: string;
  readonly year: number;
  readonly img: string | null;
  readonly yt?: string | undefined;
  /** What kind of making it is: woodworking, 3D printing, electronics. */
  readonly type: string;
  readonly tags: readonly string[];
  readonly priority?: 1 | 2 | 3 | undefined;
  /** The gear it was made with, by its names in toolkit.yaml. */
  readonly gear: readonly string[];
  readonly sub: ProjectView;
  readonly views: readonly ProjectView[];
  /** This part's words in Markdown, from the file's body. */
  readonly text?: string | undefined;
  readonly badge?: string | undefined;
  readonly materials?: string | undefined;
  readonly time?: string | undefined;
  readonly tools?: string | undefined;
  readonly dims?: string | undefined;
  readonly cost?: string | undefined;
  readonly ext?: { readonly label: string; readonly url: string } | undefined;
  readonly plans?: string | undefined;
  readonly files?: string | undefined;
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
  readonly firstRan?: HostedPost["firstRan"];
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
