// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Zod schemas for every content file in `content/` (N-123, N-128). The schemas that use labels
 * are built from `labels.yaml`, so a record with an unknown label fails to load.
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
const link = z.strictObject({ label: text, path: text });

/** `site.yaml`: name, description, public address, menus, profiles and headline numbers. */
export const siteSchema = z.strictObject({
  name: text,
  description: text,
  url,
  menu: z.array(link).min(1),
  more: z.array(link),
  profiles: z.array(z.strictObject({ name: text, handle: text, url, icon: text })),
  stats: z.array(z.strictObject({ value: text, label: text })),
});

/** One title held at a role or school. */
const titleSchema = z.strictObject({ title: text, when: text });

/** The schemas that check labels, built from the labels file. */
export const schemasFor = (labels: Labels) => {
  const org = oneOf(labels.orgs, "org");
  const role = z.strictObject({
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
    id: text.optional(),
    org: text,
    when: text,
    titles: z.array(titleSchema).min(1),
  });
  const software = z.strictObject({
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
    })
    .refine((p) => (p.hosted ? Boolean(p.slug) : Boolean(p.url && p.source)), {
      error: "a hosted post needs a slug; an external post needs a url and a source",
    });
  return {
    roles: z.array(role),
    education: z.array(school),
    software: z.array(software),
    research: z.array(research),
    talks: z.array(talk),
    workshop: z.array(project),
    studio: z.array(work),
    posts: z.array(post),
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
  contact: text,
  issue: text,
});

/** Who made a stand-in photo, and under what licence. */
const creditSchema = z.strictObject({
  title: text,
  artist: text,
  license: z.string(),
  source: url,
});

/** `media.yaml`: every image and film, with its size and whether it is a stand-in. */
export const mediaSchema = z.strictObject({
  images: z.array(
    z.strictObject({
      key: text,
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      widths: z.array(z.number().int().positive()).min(1),
      standin: z.boolean(),
      credit: creditSchema.optional(),
    }),
  ),
  films: z.array(
    z.strictObject({
      key: text,
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      standin: z.boolean(),
      from: z.array(text).optional(),
    }),
  ),
});

type Schemas = ReturnType<typeof schemasFor>;
/** The site's name, menus and profiles. */
export type Site = z.infer<typeof siteSchema>;
/** One role in the experience timeline. */
export type Role = z.infer<Schemas["roles"]>[number];
/** One school. */
export type School = z.infer<Schemas["education"]>[number];
/** One repository. */
export type Repo = z.infer<Schemas["software"]>[number];
/** One paper or patent. */
export type Paper = z.infer<Schemas["research"]>[number];
/** One recorded talk. */
export type Talk = z.infer<Schemas["talks"]>[number];
/** One workshop project. */
export type Project = z.infer<Schemas["workshop"]>[number];
/** One Studio work. */
export type Work = z.infer<Schemas["studio"]>[number];
/** One post, hosted or external. */
export type Post = z.infer<Schemas["posts"]>[number];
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
