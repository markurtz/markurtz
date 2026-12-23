// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Zod schemas for every content collection in `src/content/`. `src/content.config.ts` gives them to
 * Astro, and `files.ts` reads the same files for the scripts and tests that run outside Astro. The
 * schemas that use labels are built from site.yaml's labels, so a record with an unknown label fails.
 *
 * @module
 */

import { z } from "zod";
import { preview, type MediaRecord, type RecordFile } from "@markurtz/media-contract/records";
import { pageSchema as pageDoc } from "@markurtz/content/schema";

/** The labels file: the only values filters may narrow by. */
export const labelsSchema = z.strictObject({
  orgs: z.array(z.string()).min(1),
  software: z.strictObject({
    kind: z.array(z.string()),
    status: z.array(z.string()),
    lang: z.array(z.string()),
    /** My part in a project, one word for each kind of part so every card says it the same way. */
    role: z.array(z.string()),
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
  /** Experiments: how each one stands, then its tags. */
  experiments: z.strictObject({ status: z.array(z.string()), tag: z.array(z.string()) }),
  posts: z.strictObject({ section: z.array(z.string()), sub: z.array(z.string()) }),
  /** The tags a photo or film may carry, by group. */
  media: z.strictObject({
    who: z.array(z.string()),
    what: z.array(z.string()),
    scene: z.array(z.string()),
  }),
});

export { TAG_GROUPS, tagLeaf, type TagGroup } from "@markurtz/media-contract/tags";

/** The parsed labels file. */
export type Labels = z.infer<typeof labelsSchema>;

/** A label that must be one of a list from site.yaml's labels. */
const oneOf = (list: readonly string[], what: string): z.ZodString =>
  z
    .string()
    .refine((v) => list.includes(v), {
      error: (issue) =>
        `unknown ${what} label "${String(issue.input)}"; add it to site.yaml's labels`,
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
/** Where a record sits in its list: pages show records in this order, not in file order. */
const order = z.number().int().positive();

/** One title, with its own dates when the role had more than one. */
const titleSchema = z.strictObject({ title: text, when: text.optional() });

/** The schemas that check labels, built from the labels file: one record each. */
export const schemasFor = (labels: Labels) => {
  const org = oneOf(labels.orgs, "org");
  /** Records made in a role or at a school, by kind and id (a Lab project by its slug). */
  const built = z
    .array(z.strictObject({ kind: z.enum(["software", "research", "talk", "project"]), id: text }))
    .optional();
  const role = z.strictObject({
    order,
    id: text,
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
    /** What I did there, one line each, under the role on the timeline. */
    bullets: z.array(text).optional(),
    /** Records made there, by kind and id, shown as cards under the role. */
    built,
  });
  const school = z.strictObject({
    order,
    /** Its org label: the records filed under it fill its "All ..." links. */
    id: text.optional(),
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
    /** Records made there, by kind and id (a Lab project by its slug), shown as cards under the school. */
    built,
  });
  const software = z.strictObject({
    order,
    id: text,
    /** The GitHub account it lives under: the card links to `github.com/<owner>/<name>`. */
    owner: text,
    /** The repository's name on GitHub. */
    name: text,
    desc: text,
    kind: oneOf(labels.software.kind, "software kind"),
    /** My part in it, such as Creator or Lead. */
    role: oneOf(labels.software.role, "software role"),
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
    /**
     * Not open source: the card says "Not public" and links to `url` instead of GitHub, or to
     * nothing when it has no `url`.
     */
    closed: z.boolean().optional(),
    url: url.optional(),
    /**
     * Its logo: the name of its files in `src/assets/logos/`, `<logo>-ink.svg` (its shape in
     * currentColor) and, for a logo with more than one color, `<logo>-color.svg`. `none` for a
     * project without one.
     */
    logo: text,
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
    /**
     * Its paper, code and other links elsewhere, each with a label. A PDF the site hosts comes
     * from its media record (a PDF synced to the paper) and leads them.
     */
    links: z.array(z.strictObject({ label: text, url })),
    tags: z.array(oneOf(labels.research.topic, "research topic")),
    org,
    /** One line on what came of it. Kept for later; the site doesn't show it yet. */
    result: text.optional(),
  });
  /**
   * A talk: its recording (`yt`), its event page (`event`), or both. Its slides come from its media
   * record (a PDF synced to the talk); a talk with none of the three is refused.
   */
  const talk = z.strictObject({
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
    /** Its picture when there's no recording yet, by key: a site picture in photos.yaml, such as site/avatar. */
    img: text.optional(),
    /** Its event page. */
    event: url.optional(),
    /** What the event link is, for its label: an event page (the default), a session page, an
     * episode page or an event post. */
    eventKind: z.enum(["event", "session", "episode", "post"]).optional(),
    tags: z.array(oneOf(labels.talks.kind, "talk kind")).min(1),
    org,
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
   * One Lab project's page document, `lab/projects/<slug>/page.yaml` for the page
   * lab/projects/<slug>/: the shared page keys (title, summary, date as its year), these keys, and
   * its layout, with its words in `intro`.
   *
   * Its build, design and code are its parts, each there when its block is, even as `{}`: its page
   * leads with the first it has, in that order, and shows the others below. The intro before any
   * `## ` heading is the first part's words, which the page heads with "How I built it", "The plans"
   * or "The code"; each later part with words starts at its own heading, in part order, and no other
   * `## ` heading may appear. The page puts each part's link and the plans after the words.
   */
  const project = pageDoc({
    /** Where it sits in Lab's list. */
    order,
    /** One line on it, under the title and in its card. */
    summary: text,
    yt: text.optional(),
    /** What kind of making it is, for the By type sort: woodworking, 3D printing, electronics. */
    type: oneOf(labels.projects.type, "project type"),
    tags: z.array(oneOf(labels.projects.tag, "project tag")),
    /**
     * What I made it with, by the gear's names in toolkit/page.yaml: its page links each to it there.
     */
    gear: z.array(text).default([]),
    /**
     * How I built it, its words in the intro: `status` (a project status label; Done when left
     * out), `materials`, `time`, `dims` and `cost` (text, shown as written) and `link`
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
    /**
     * A photo for each step of its guide (`guide.cook`) that has one: the step's number, then the
     * item's number in its media record, such as `3: 7`.
     */
    steps: z.record(z.string().regex(/^[1-9]\d*$/), z.number().int().positive()).optional(),
  }).refine((w) => Boolean(w.build ?? w.design ?? w.code), {
    error: "a project needs a build, a design or code",
  });
  /**
   * One Studio album's page document, `studio/albums/<slug>/page.yaml`: the shared page keys
   * (title, summary, date and until, priority, tags as the kinds of photos it holds), these keys,
   * and its layout, with the trip in my words in `intro`. Its list sorts newest first by date.
   */
  const work = pageDoc({
    /** One line on the trip, under the title. */
    summary: text,
    /** What kind of photos it holds. Kept for a filter; the site doesn't read it yet. */
    tags: z.array(oneOf(labels.studio.kind, "studio kind")).min(1),
    /** The part of the world, for the region filter. */
    region: oneOf(labels.studio.region, "studio region"),
    /** Where it was, in full. */
    place: text,
    /** A shorter place for cards, such as a country. */
    area: text.optional(),
    /** Its dates as shown, when date and until can't say them, such as "…, mostly weekends". */
    when: text.optional(),
    /** The camera, shown in the trip's facts. */
    camera: text,
    /** The lenses, shown in the trip's facts. */
    lenses: text.optional(),
    /** What the photos were edited in. */
    editor: text,
    /** An album of many trips: its description says "moments from {place}", not "my trip to". */
    manyTrips: z.literal(true).optional(),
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
  /**
   * A hosted post's page document (`blog/posts/<yyyy-mm>-<slug>/page.yaml`, its words its body's
   * rows): the shared page keys (title, summary for the blog list and the feeds,
   * date, pin), these keys, and its layout, written in order.
   */
  const hosted = pageDoc({
    /** One day: the feeds and the blog's order go by it (a year alone reads as a number). */
    date: z.preprocess((v) => (typeof v === "number" ? String(v) : v), isoDate),
    until: z.undefined({ error: "a post is dated one day: leave until out" }).optional(),
    flow: z.literal("written", { error: "a post is laid out as written" }).default("written"),
    lang: z.literal("en"),
    section: oneOf(labels.posts.section, "post section"),
    sub: oneOf(labels.posts.sub, "post sub-section"),
    /** A picture of the site's own (`site/<name>`) for its card and link previews. */
    img: text.optional(),
    read: z.number().int().positive().optional(),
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

/**
 * One thing in a toolkit group: its name, what it is or why I use it, and `exif`, other names its
 * photos give it (a phone's name for itself), so they find it here.
 */
const toolkitItem = z.strictObject({
  name: text,
  why: text.optional(),
  exif: z.array(text).optional(),
});

/**
 * Toolkit's gear, as its page reads it from `toolkit/page.yaml`: its three groups (its sections),
 * each a run of kinds (its gear rows) with their sub-groups, so new gear is a line in a sub-group.
 */
export const toolkitSchema = z.strictObject({
  updated: text,
  /** Toolkit's groups, in order: each an `id`, a `name` and its run of cards. */
  sections: z
    .array(
      z.strictObject({
        /** The group's link, such as `workshop` for `toolkit/#workshop`. It never follows the name. */
        id: anchor,
        name: text,
        cards: z
          .array(
            z.strictObject({
              /** The kind's link, such as `lenses` for `toolkit/#lenses`. */
              id: anchor,
              name: text,
              /** One line on what's inside, beside its name. */
              summary: text,
              /** Hidden kinds stay in the file but not on the page. */
              hidden: z.literal(true).optional(),
              /** Up to five sub-groups, each a small label over its chips. */
              groups: z
                .array(
                  z.strictObject({
                    name: text,
                    /** Gear I no longer use: the kind's last sub-group, in a quieter style. */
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

/** The accessibility statement's words, from its page.yaml's summary and facts. */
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

/** A photo kept in the repo, by key: `site/<name>` is src/assets/photos/<name>.webp. */
const photoKey = z
  .string()
  .regex(/^site\/[a-z0-9]+(?:-[a-z0-9]+)*$/, "site/<name>, such as site/avatar");

/**
 * `photos.yaml`: the site's own pictures kept in the repo (src/assets/photos/), such as the avatar,
 * with each one's size, alt text and license. A placeholder has no file: it shows its drawing from
 * `src/assets/placeholders/`. Every other picture and film is an item's, in its record, the
 * `media.yaml` in its page's folder under `src/content/`.
 */
export const photosSchema = z.strictObject({
  images: z.array(
    z
      .strictObject({
        key: photoKey,
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        widths: z.array(z.number().int().positive()).min(1),
        placeholder: z.literal(true).optional(),
        /** The blurred preview pages show while the photo loads. */
        preview: preview.optional(),
        /** What it shows, for people who cannot see it. A page may give its own. */
        alt: text.optional(),
        /** Who made it. */
        credit: text.optional(),
        /** Its license, such as "All rights reserved". */
        license: text.optional(),
        /** A line shown under it where a page shows captions. */
        caption: text.optional(),
      })
      .superRefine((m, ctx) => {
        if (m.placeholder) return;
        for (const key of ["alt", "license", "preview"] as const)
          if (!m[key])
            ctx.addIssue({
              code: "custom",
              path: [key],
              message: `a ${key} for every photo that is not a placeholder`,
            });
      }),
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

/** The heading of a part a plain page draws itself. */
const sectionCopy = z.strictObject({ title: text });

/** A "see all" link: where it goes and its words. */
const moreLink = z.tuple([z.string(), text]);

/**
 * One row of one of the site's own pages, in the order its page.yaml writes them: a section's
 * heading, words in Markdown, cards for pages of their own (`pages`), hand-picked entries of one
 * kind (`picks`, by the key its cards are named by), or every entry of a kind (`list`), narrowed
 * to `only` (its folders' names) and cut to `limit`.
 */
const pagePart = z.discriminatedUnion("row", [
  z.strictObject({ row: z.literal("section"), id: text, title: text }),
  z.strictObject({ row: z.literal("text"), text: z.string(), more: moreLink.optional() }),
  // A run of picks is empty only when a build skips every one of them, each a draft.
  z.strictObject({ row: z.literal("pages"), cards: z.array(pageCard) }),
  z.strictObject({
    row: z.literal("picks"),
    kind: z.enum(["software", "talk", "paper", "project", "studio", "post"]),
    keys: z.array(text),
    more: moreLink.optional(),
  }),
  z.strictObject({
    row: z.literal("list"),
    kind: text,
    /** The labels it narrows by, as written, for a page that narrows its list itself. */
    where: z.record(z.string(), z.unknown()).optional(),
    only: z.array(text).optional(),
    limit: z.number().int().positive().optional(),
    more: moreLink.optional(),
  }),
]);

/** One row of one of the site's own pages. */
export type PagePart = z.infer<typeof pagePart>;

/**
 * One of the site's own pages' words as its page code reads them, from its page.yaml (see
 * static.ts): its head and header lines, its sections' words and picks, and its short copy.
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
  /** The headings of the parts a plain page draws itself, by its kind's slot. */
  sections: z.record(z.string(), sectionCopy).optional(),
  /** Rows of words, such as a table's, by name. */
  rows: z.record(z.string(), z.array(z.array(z.string()))).optional(),
  /** Any other short copy, by name. */
  strings: z.record(z.string(), z.string()).optional(),
  /** Its rows, in the order written. */
  parts: z.array(pagePart).default([]),
  /** Its page.yaml, for messages about what its page can't draw. */
  file: z.string().default("page.yaml"),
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
export type Paper = z.infer<Schemas["research"]> & {
  /** Its PDF's address on the media host, from its media record. */
  readonly pdf?: string | undefined;
};
/** One recorded talk. */
export type Talk = z.infer<Schemas["talks"]> & {
  /** Its slides' address on the media host, from its media record. */
  readonly slides?: string | undefined;
};
/** A Lab project file's front matter, checked. */
export type ProjectPage = z.infer<Schemas["projects"]>;
/** A Lab project's facts as its pages read them, from its page document. */
export interface ProjectFacts {
  readonly order: number;
  readonly title: string;
  readonly desc: string;
  readonly year: number;
  readonly yt?: string | undefined;
  readonly type: string;
  readonly tags: readonly string[];
  readonly priority?: 1 | 2 | 3 | undefined;
  readonly gear: readonly string[];
  readonly build?: ProjectPage["build"];
  readonly design?: ProjectPage["design"];
  readonly code?: ProjectPage["code"];
}
/** One Lab project as its folder gives it: its facts, its slug (the folder's name) and its words. */
export type ProjectRecord = ProjectFacts & {
  readonly slug: string;
  /** Its words in Markdown, its page's intro; left out, it has none. */
  readonly body?: string | undefined;
  /** Its covers, by number (`top.covers`). */
  readonly covers?: readonly (number | string)[] | undefined;
  /** Its guide's step photos: the item's number, by the step's (`steps`). */
  readonly steps?: Readonly<Record<string, number>> | undefined;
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
  /** The gear it was made with, by its names in toolkit/page.yaml. */
  readonly gear: readonly string[];
  readonly sub: ProjectView;
  readonly views: readonly ProjectView[];
  /** This part's words in Markdown, from the file's body. */
  readonly text?: string | undefined;
  readonly badge?: string | undefined;
  readonly materials?: string | undefined;
  readonly time?: string | undefined;
  readonly dims?: string | undefined;
  readonly cost?: string | undefined;
  readonly ext?: { readonly label: string; readonly url: string } | undefined;
  readonly plans?: string | undefined;
  readonly files?: string | undefined;
  /** Its PDFs and other files to download, from its media record, in page order. */
  readonly downloads?: readonly Download[] | undefined;
}

/** One file a page offers to download: a PDF, or a 3D, CAD or data file. */
export interface Download {
  /** Its address on the media host. */
  readonly href: string;
  /** Its file name, as it saves. */
  readonly name: string;
  readonly title?: string | undefined;
  readonly kind: "pdf" | "file";
  readonly bytes: number;
  readonly pages?: number | undefined;
}
/** One Studio album's file. */
export type AlbumPage = z.infer<Schemas["studio"]>;
/** One Studio album's facts as its pages read them, from its page document. */
export interface WorkRecord {
  /** Its place in Studio's list: newest first by date. */
  readonly order: number;
  readonly slug: string;
  readonly priority?: 1 | 2 | 3 | undefined;
  readonly region: string;
  readonly title: string;
  readonly place: string;
  readonly area?: string | undefined;
  readonly year: number;
  /** The card's year when the trip spans two, such as 2024–25. */
  readonly shown?: string | undefined;
  /** The trip's dates, such as "Aug 31–Sep 7, 2026". */
  readonly dates: string;
  readonly camera: string;
  readonly lenses?: string | undefined;
  readonly editor: string;
  readonly manyTrips?: boolean | undefined;
  /** One line on the trip, under the title: its summary. */
  readonly moment: string;
  /** The trip in my words: its intro. */
  readonly story?: string | undefined;
  readonly kinds: readonly string[];
  readonly yt?: string | undefined;
  /** Its covers, by number (`top.covers`). */
  readonly covers?: readonly (number | string)[] | undefined;
}
/** One place an album's photos were taken: a town, its country and its pin, with those photos. */
export interface WorkPlace {
  readonly name: string;
  readonly country?: string | undefined;
  readonly pin?: readonly [number, number] | undefined;
  readonly photos: readonly string[];
}
/**
 * One Studio album as its pages show it: its file, with its photos, places and film from its
 * media record (`src/content/studio/albums/<slug>/media.yaml`).
 */
export type Work = WorkRecord & {
  /** Its photos' keys, in page order. */
  readonly photos: readonly string[];
  readonly places?: readonly WorkPlace[] | undefined;
  /** Its film: its key and length. */
  readonly film?: { readonly key: string; readonly dur: string } | undefined;
};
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
export type HostedPage = z.infer<Schemas["hosted"]>;
/** A hosted post's facts as the blog reads them, from its page document. */
export interface HostedPost {
  readonly title: string;
  readonly date: string;
  readonly lang: "en";
  readonly section: string;
  readonly sub: string;
  readonly excerpt?: string | undefined;
  readonly img?: string | undefined;
  readonly read?: number | undefined;
  readonly pin?: boolean | undefined;
  readonly list?: "explainers" | "notes" | undefined;
  readonly firstRan?: HostedPage["firstRan"];
}
/** The kit page. */
export type Toolkit = z.infer<typeof toolkitSchema>;
/** The accessibility statement. */
export type Accessibility = z.infer<typeof accessibilitySchema>;
/** The site's own pictures (photos.yaml). */
export type Photos = z.infer<typeof photosSchema>;
export type { MediaRecord, RecordFile };

/** One picture as pages show it: an item's file, a photo kept in the repo, or a placeholder. */
export interface Image {
  /** Its address: an item's page path and number (`studio/albums/antarctica/01`), or `site/<name>`. */
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly widths: readonly number[];
  /** No file yet: it shows its drawing. */
  readonly placeholder?: boolean | undefined;
  readonly preview?: string | undefined;
  /** The version in its web copies' names, for a file on the media host. */
  readonly version?: string | undefined;
  readonly taken?: string | undefined;
  readonly tags?: RecordFile["tags"];
  readonly place?: RecordFile["place"];
  readonly alt?: string | undefined;
  /** A short title for its page, cards and link previews. */
  readonly headline?: string | undefined;
  /** Who took it. */
  readonly creator?: string | undefined;
  /** Who to credit, where it isn't the creator alone. */
  readonly credit?: string | undefined;
  /** Its copyright notice, such as "© 2024 Mark Kurtz". */
  readonly copyright?: string | undefined;
  readonly license?: string | undefined;
  /** The software it was edited with, as Toolkit names it. */
  readonly software?: string | undefined;
  readonly caption?: string | undefined;
  readonly camera?: string | undefined;
  readonly lens?: string | undefined;
  readonly exposure?: RecordFile["exposure"];
  /** How large it shows in its album's grid: 1 (the default), 2 or 3 columns. */
  readonly priority?: RecordFile["priority"];
  /** Exported with HDR: each width has an HDR copy, which HDR screens get in the large views. */
  readonly hdr?: true | undefined;
}

/** One film as pages show it. */
export interface Film extends Omit<Image, "widths" | "hdr"> {
  /** Its copies, by their short side: 1080, and 2160 for a 4K film. */
  readonly copies: readonly number[];
  /** Its length, as m:ss. */
  readonly duration?: string | undefined;
}

/** Every picture and film the pages show, by key. */
export interface Media {
  readonly images: readonly Image[];
  readonly films: readonly Film[];
}

/** The record collections: a folder of one YAML file per record (a hosted post is a folder of its own). */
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
export const DOCUMENTS = ["labels", "toolkit", "accessibility", "photos"] as const;

/** One single-document collection's name. */
export type DocumentCollection = (typeof DOCUMENTS)[number];
