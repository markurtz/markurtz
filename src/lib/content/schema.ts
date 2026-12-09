// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Zod schemas for every content collection in `content/`. `src/content.config.ts` gives them to
 * Astro, and `files.ts` reads the same files for the scripts and tests that run outside Astro. The
 * schemas that use labels are built from `labels.yaml`, so a record with an unknown label fails.
 *
 * @module
 */

import { z } from "zod";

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
  workshop: z.strictObject({
    sub: z.array(z.string()),
    tag: z.array(z.string()),
    badge: z.array(z.string()),
  }),
  studio: z.strictObject({ region: z.array(z.string()), kind: z.array(z.string()) }),
  posts: z.strictObject({ section: z.array(z.string()), sub: z.array(z.string()) }),
});

/** The parsed labels file. */
export type Labels = z.infer<typeof labelsSchema>;

/** A label that must be one of a list from `labels.yaml`. */
const oneOf = (list: readonly string[], what: string): z.ZodString =>
  z.string().refine((v) => list.includes(v), {
    error: (issue) =>
      `unknown ${what} label "${String(issue.input)}"; add it to content/labels.yaml`,
  });

const text = z.string().min(1);
const year = z.number().int().min(1990).max(2100);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const url = z.url({ protocol: /^https?$/ });
/** Where a record sits in its list: pages show records in this order, not in file order. */
const order = z.number().int().positive();

/** One title held at a role or school. */
const titleSchema = z.strictObject({ title: text, when: text });

/** The schemas that check labels, built from the labels file: one record each. */
export const schemasFor = (labels: Labels) => {
  const org = oneOf(labels.orgs, "org");
  const role = z.strictObject({
    order,
    id: text,
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
    bullets: z.array(text).optional(),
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
  const software = z.strictObject({
    order,
    id: text,
    owner: text,
    name: text,
    desc: text,
    kind: oneOf(labels.software.kind, "software kind"),
    role: text,
    lang: oneOf(labels.software.lang, "language"),
    year,
    status: oneOf(labels.software.status, "software status"),
    tags: z.array(text),
    org,
    size: z.enum(["f", "s"]),
    pin: z.boolean().optional(),
  });
  const research = z.strictObject({
    order,
    id: text,
    kind: oneOf(labels.research.kind, "research kind"),
    pin: z.boolean().optional(),
    title: text,
    authors: text,
    venue: text,
    year,
    cites: z.number().int().nonnegative().optional(),
    links: z.array(z.strictObject({ label: text, url })),
    tags: z.array(oneOf(labels.research.topic, "research topic")),
    org,
    result: text.optional(),
  });
  const talk = z.strictObject({
    order,
    id: text,
    featured: z.boolean().optional(),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    title: text,
    venue: text,
    year,
    yt: text,
    tags: z.array(oneOf(labels.talks.kind, "talk kind")).min(1),
    org,
  });
  const project = z.strictObject({
    order,
    slug: text,
    sub: oneOf(labels.workshop.sub, "workshop section"),
    tbd: z.array(z.enum(["title", "year", "desc", "files"])).optional(),
    ask: text.optional(),
    title: text,
    desc: text,
    year,
    img: text.nullable(),
    yt: text.optional(),
    tags: z.array(oneOf(labels.workshop.tag, "workshop tag")),
    pin: z.boolean().optional(),
    badge: oneOf(labels.workshop.badge, "workshop badge").optional(),
    ext: z.strictObject({ label: text, url }).optional(),
    materials: text.optional(),
    time: text.optional(),
    tools: text.optional(),
    dims: text.optional(),
    cost: text.optional(),
    files: text.optional(),
  });
  const work = z.strictObject({
    order,
    slug: text,
    region: oneOf(labels.studio.region, "studio region"),
    guessed: z.boolean().optional(),
    title: text,
    place: text,
    area: text.optional(),
    year,
    shown: text.optional(),
    kinds: z.array(oneOf(labels.studio.kind, "studio kind")).min(1),
    photos: z.array(text).min(1),
    film: z
      .strictObject({ key: text, dur: z.string().regex(/^\d+:\d{2}$/, "a length as m:ss") })
      .optional(),
    yt: text.optional(),
    pin: z.boolean().optional(),
  });
  const post = z
    .strictObject({
      title: text,
      date: isoDate,
      section: oneOf(labels.posts.section, "post section"),
      sub: oneOf(labels.posts.sub, "post sub-section"),
      source: text.optional(),
      url: url.optional(),
      pin: z.boolean().optional(),
      hosted: z.boolean().optional(),
      slug: text.optional(),
      excerpt: text.optional(),
      img: text.optional(),
      read: z.number().int().positive().optional(),
      order,
    })
    .refine((p) => (p.hosted ? Boolean(p.slug) : Boolean(p.url && p.source)), {
      error: "a hosted post needs a slug; an external post needs a url and a source",
    });
  return {
    roles: role,
    education: school,
    software,
    research,
    talks: talk,
    workshop: project,
    studio: work,
    posts: post,
  };
};

/** `uses.yaml`: the kit page's groups. */
export const usesSchema = z.strictObject({
  updated: text,
  groups: z.array(
    z.strictObject({
      name: text,
      items: z.array(z.strictObject({ icon: text, name: text, model: text, why: text })).min(1),
    }),
  ),
});

/** `accessibility.yaml`: the accessibility statement's words. */
export const accessibilitySchema = z.strictObject({
  reviewed: text,
  lede: text,
  target: text,
  testing: z.array(text).min(1),
  limitations: z.array(text),
  report: text,
  issue: text,
});

/**
 * `media.yaml`: every image and film, with its size. A placeholder has no file yet and shows
 * `media/placeholder.svg` until its photo or film is uploaded.
 */
export const mediaSchema = z.strictObject({
  images: z.array(
    z.strictObject({
      key: text,
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      widths: z.array(z.number().int().positive()).min(1),
      placeholder: z.boolean().optional(),
    }),
  ),
  films: z.array(
    z.strictObject({
      key: text,
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      placeholder: z.boolean().optional(),
    }),
  ),
});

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
/** One workshop project. */
export type Project = z.infer<Schemas["workshop"]>;
/** One Studio work. */
export type Work = z.infer<Schemas["studio"]>;
/** One post, hosted or external. */
export type Post = z.infer<Schemas["posts"]>;
/** The kit page. */
export type Uses = z.infer<typeof usesSchema>;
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
  "workshop",
  "studio",
  "posts",
] as const;

/** One record collection's name. */
export type RecordCollection = (typeof RECORDS)[number];

/** The single-document collections: one YAML file each. */
export const DOCUMENTS = ["labels", "uses", "accessibility", "media"] as const;

/** One single-document collection's name. */
export type DocumentCollection = (typeof DOCUMENTS)[number];
