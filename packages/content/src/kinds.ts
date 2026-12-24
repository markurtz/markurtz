// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The kind registry: every kind of page the site has, where its folders are, how its pages are
 * laid out, its own keys (`facts` in `page.yaml`) and their rules, its companion files and what it
 * calls its entries. The site builds every page from it, and the Site manager makes its forms,
 * templates and checks from it, so a kind is defined once.
 *
 * A page's folder is its address: `professional/software/guidellm/page.yaml` is the page
 * /professional/software/guidellm. {@link kindAt} names the kind a folder holds.
 *
 * @module
 */

import { z } from "zod";
import { ITEMS } from "@markurtz/media-contract/records";
import { ID, pageSchema, type Layout } from "./schema.ts";
import { SHARED_KEYS, type PageShape } from "./short.ts";
import { valuesOf, type Site } from "./site.ts";

const text = z.string().trim().min(1);
const url = z.url({ protocol: /^https?$/ });
/** A YouTube video's id: the 11 letters, digits, `-` or `_` after `v=` in its address. */
const video = z
  .string()
  .trim()
  .regex(/^[\w-]{11}$/, {
    error: "a YouTube video's id: the 11 characters after v= in its address",
  });

/** One picture: a file of the page's own by its number in media.yaml, or a site picture by key. */
const onePicture = z
  .union([z.number().int().positive(), text])
  .meta({ "x-takes": "a file of the page's own by number, or a site picture such as home/01" });
/** Where an entry sits in its list. */
const order = z.number().int().positive();
/** A page's address inside the site, such as /professional/software/guidellm. */
const address = z
  .string()
  .regex(
    /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/,
    "an address, such as /professional/software/guidellm",
  )
  .meta({ "x-takes": "a page's address, such as /professional/software/guidellm" });
/** What a role or a school made: a software, paper, talk or project page's address. */
const madeThere = address.meta({
  "x-takes": "a software, paper, talk or project page's address",
  "x-kinds": ["software", "research", "talk", "project"],
});
/** A piece of gear, by its name on Toolkit (or one of its exif names there). */
const gearName = text.meta({ "x-takes": "a name on Toolkit", "x-names": "toolkit" });
/** A year alone: an entry dated by its year. */
const yearOnly = z.preprocess(
  (v) => (typeof v === "number" ? String(v) : v),
  z
    .string()
    .regex(/^\d{4}$/, "a year, such as 2024")
    .meta({ "x-takes": "a year, such as 2024" }),
);
/** A year or a month: `2024` or `2024-10`. */
const yearOrMonth = z.preprocess(
  (v) => (typeof v === "number" ? String(v) : v),
  z
    .string()
    .regex(/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/, "a year or a month, such as 2024 or 2024-10")
    .meta({ "x-takes": "a year or a month, such as 2024 or 2024-10" }),
);
/** One day, as YAML may give it (a Date for an unquoted day). */
const oneDay = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" ? String(v) : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "one day, such as 2025-06-20")
    .meta({ "x-takes": "one day, such as 2025-06-20" }),
);
/** A day or a month, for a post whose day isn't known. */
const dayOrMonth = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}(?:-\d{2})?$/, "a day, or a month when the day isn't known")
    .meta({ "x-takes": "a day, or a month when the day isn't known" }),
);

/** What a kind calls its entries, for its list and its cards. */
export interface Nouns {
  /** Many of them, in a sentence: "projects". */
  readonly noun: string;
  /** One of them: "project". */
  readonly one?: string;
  /** Their list's name, for screen readers: "Projects". */
  readonly label?: string;
}

/** A label check, for a fact that takes one of a list in site.yaml. */
export type LabelOf = (path: string) => z.ZodString;

/** One kind of page, its own keys' shape `F`. */
export interface Kind<F extends z.ZodRawShape = z.ZodRawShape> {
  readonly name: string;
  /**
   * Its folders, by address: `professional/software/<slug>` for a folder of entries, or one
   * address for a page of its own (`about`; Home is the empty address).
   */
  readonly folder: string;
  /** How its pages are laid out. */
  readonly shape: PageShape;
  /** How its pages open when page.yaml says nothing. */
  readonly top?: Layout | "art";
  /** Its Cooklang file beside page.yaml, shown first unless a cook row places it. */
  readonly cook?: "recipe" | "guide";
  /** Whether its pages have pictures, films or files of their own (media.yaml). */
  readonly media: boolean;
  /** Whether each entry is a page of its own; card-only entries open as details instead. */
  readonly page: boolean;
  readonly nouns?: Nouns;
  /**
   * Its own keys, written under facts, and any shared key it narrows (a post's date is a day), with
   * their rules. A list of labels comes from site.yaml.
   */
  readonly facts: (label: LabelOf) => F;
  /** A rule across its keys, beyond each key's own. */
  readonly refine?: (page: Record<string, unknown>) => string | undefined;
  /** Whether its first row is a section whose title its top shows in place of the page's title. */
  readonly heading?: true;
  /**
   * The parts a page of its own draws from its facts or the site's code, in order: each goes under
   * a section of its body written with nothing under it, the first such section the first part.
   */
  readonly slots?: readonly string[];
}

/** A kind, its fields filled. */
const kind = <F extends z.ZodRawShape>(k: Kind<F>): Kind<F> => k;

/** Laid out as written, words first. */
const written: PageShape = { flow: "written", intro: false };
/** Laid out as written, the first text row its intro. */
const story: PageShape = { flow: "written", intro: true };

/** A card-only entry's shared keys: dated by year, in its list's order. */
const entryKeys = { date: yearOnly, order, summary: text.optional() };

/** A page of its own that is no entry: no date needed. */
const pageKeys = { date: z.undefined({ error: "a page of its own takes no date" }).optional() };

/**
 * A page of its own, at one address: a section or list page, or a plain page. Its words are its
 * title, summary and body rows; any keys of its own are written under facts.
 */
const own = (
  name: string,
  folder: string,
  facts: (label: LabelOf) => z.ZodRawShape = () => ({}),
  layout: Pick<Kind, "heading" | "slots"> = {},
) =>
  kind({
    name,
    folder,
    shape: written,
    top: "art",
    media: false,
    page: true,
    facts: (label) => ({ ...pageKeys, ...facts(label) }),
    ...layout,
  });

/** Rows of words, such as a table's, one list per row. */
const rows = z.array(z.array(text).min(1)).min(1);

/** A role's or a school's title: its words, with its own dates when there was more than one. */
const title = z.union([text, z.strictObject({ title: text, when: text.optional() })]);

/** A role, or a school (`school: true`), on Professional's timeline. */
export const EXPERIENCE = kind({
  name: "experience",
  folder: "professional/experience/<slug>",
  shape: written,
  media: false,
  page: false,
  facts: () => ({
    date: yearOnly,
    until: yearOnly.optional(),
    order,
    /** A school, listed under Education. */
    school: z.literal(true).optional(),
    /** Each title held there, newest first. */
    titles: z.array(title).min(1),
    /** What I did there, one line each. */
    bullets: z.array(text).optional(),
    /** What I made there, by address. */
    built: z.array(madeThere).optional(),
  }),
  refine: (p) =>
    p["school"] && p["bullets"] ? "a school lists what was built there, not bullets" : undefined,
});

/** A post published elsewhere: a link to it, with the blog's own posts. */
export const EXTERNAL = kind({
  name: "external",
  folder: `${ITEMS.post.folder}/<slug>`,
  shape: written,
  media: false,
  page: false,
  nouns: { noun: "posts", one: "post", label: "Posts" },
  facts: (label) => ({
    date: dayOrMonth,
    until: z.undefined({ error: "a post is dated one day: leave until out" }).optional(),
    section: label("posts.section"),
    sub: label("posts.sub"),
    /** Where it was published, such as a company blog. */
    /**
     * The job or school I wrote it in, when its date picks the wrong one: Professional counts it
     * there, and the Blog's Written at filter finds it. Left out, a professional post goes to the
     * job its date falls in.
     */
    org: label("orgs").optional(),
    source: text,
    url: url.optional(),
    /** No copy is left online: listed with no link and an Archived label. */
    archived: z.literal(true).optional(),
    img: text.optional(),
    read: z.number().int().positive().optional(),
    list: z.enum(["explainers", "notes"]).optional(),
  }),
  refine: (p) =>
    Boolean(p["url"]) === Boolean(p["archived"])
      ? "a post elsewhere needs a url, or archived: true (and no url) when no copy is online"
      : undefined,
});

/** Software: a repository, or work with no repository of its own. */
export const SOFTWARE = kind({
  name: "software",
  folder: "professional/software/<slug>",
  shape: written,
  media: false,
  page: false,
  nouns: { noun: "projects", one: "project", label: "Projects" },
  facts: (label) => ({
    ...entryKeys,
    summary: text,
    tags: z.array(text).default([]),
    priority: z.union([z.literal(1), z.literal(2)]).optional(),
    /** Its repository on GitHub, `owner/name`: the card shows and links it. */
    repo: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, "a GitHub repository, such as vllm-project/guidellm")
      .meta({ "x-takes": "a GitHub repository, such as vllm-project/guidellm" })
      .optional(),
    /** For one with no repository of its own: the account it was made under, shown before its title. */
    owner: text.optional(),
    kind: label("software.kind"),
    role: label("software.role"),
    lang: label("software.lang").optional(),
    status: label("software.status"),
    stars: z.number().int().nonnegative().optional(),
    org: label("orgs"),
    /** Not open source: the card links to `url`, or nowhere. */
    closed: z.literal(true).optional(),
    url: url.optional(),
  }),
  refine: (p) =>
    Boolean(p["repo"]) === Boolean(p["owner"])
      ? "software has a repo (owner/name on GitHub), or an owner when it has no repository"
      : undefined,
});

/** A paper or a patent. */
export const RESEARCH = kind({
  name: "research",
  folder: `${ITEMS.paper.folder}/<slug>`,
  shape: written,
  media: true,
  page: false,
  nouns: { noun: "papers and patents", one: "paper or patent", label: "Papers and patents" },
  facts: (label) => ({
    ...entryKeys,
    tags: z.array(label("research.topic")).default([]),
    kind: label("research.kind"),
    /** Its authors, as printed. */
    authors: text,
    venue: text,
    cites: z.number().int().nonnegative().optional(),
    org: label("orgs"),
    /** Its links elsewhere by label, or a file of its own by number in media.yaml. */
    links: z.record(text, z.union([url, z.number().int().positive()])).optional(),
    /** One line on what came of it. */
    result: text.optional(),
  }),
});

/** A talk. */
export const TALK = kind({
  name: "talk",
  folder: `${ITEMS.talk.folder}/<slug>`,
  shape: written,
  media: true,
  page: false,
  nouns: { noun: "talks", one: "talk", label: "Talks" },
  facts: (label) => ({
    ...entryKeys,
    date: yearOrMonth,
    priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    tags: z.array(label("talks.kind")).min(1),
    venue: text,
    yt: video.optional(),
    /** Its picture when there's no recording yet. */
    img: onePicture.optional(),
    event: url.optional(),
    /** What the event link is: an event page (the default), a session, an episode or a post. */
    eventKind: z.enum(["event", "session", "episode", "post"]).optional(),
    org: label("orgs"),
  }),
});

/** A Lab project: how I built it, its plans or its code. */
export const PROJECT = kind({
  name: "project",
  folder: `${ITEMS.project.folder}/<slug>`,
  shape: story,
  cook: "guide",
  media: true,
  page: true,
  nouns: { noun: "projects", one: "project" },
  facts: (label) => {
    const status = label("projects.badge").optional();
    const link = z.strictObject({ label: text, url }).optional();
    return {
      date: yearOnly,
      order,
      summary: text,
      tags: z.array(label("projects.tag")).default([]),
      yt: video.optional(),
      type: label("projects.type"),
      gear: z.array(gearName).default([]),
      build: z
        .strictObject({
          status,
          materials: text.optional(),
          time: text.optional(),
          dims: text.optional(),
          cost: text.optional(),
          link,
        })
        .optional(),
      design: z
        .strictObject({
          status,
          plans: z.union([z.literal("soon"), url, z.number().int().positive()]).optional(),
          files: text.optional(),
          link,
        })
        .optional(),
      code: z.strictObject({ status, link }).optional(),
      steps: z.record(z.string().regex(/^[1-9]\d*$/), z.number().int().positive()).optional(),
    };
  },
  refine: (p) =>
    p["build"] || p["design"] || p["code"]
      ? undefined
      : "a project needs a build, a design or code",
});

/** A Studio album: a trip's pictures, laid out in time. */
export const ALBUM = kind({
  name: "album",
  folder: `${ITEMS.album.folder}/<slug>`,
  shape: { flow: "time", intro: true },
  top: "behind",
  media: true,
  page: true,
  nouns: { noun: "albums", one: "album", label: "Albums" },
  facts: (label) => ({
    summary: text,
    tags: z.array(label("studio.kind")).min(1),
    region: label("studio.region"),
    place: text,
    area: text.optional(),
    /** Its dates as shown, when date and until can't say them. */
    when: text.optional(),
    camera: text,
    lenses: text.optional(),
    editor: text,
    manyTrips: z.literal(true).optional(),
    yt: video.optional(),
  }),
});

/** A post hosted here, its words its body's rows. */
export const POST = kind({
  name: "post",
  folder: `${ITEMS.post.folder}/<slug>`,
  shape: written,
  media: true,
  page: true,
  nouns: { noun: "posts", one: "post", label: "Posts" },
  facts: (label) => ({
    date: oneDay,
    until: z.undefined({ error: "a post is dated one day: leave until out" }).optional(),
    section: label("posts.section"),
    sub: label("posts.sub"),
    img: onePicture.optional(),
    /**
     * The job or school I wrote it in, when its date picks the wrong one: Professional counts it
     * there, and the Blog's Written at filter finds it. Left out, a professional post goes to the
     * job its date falls in.
     */
    org: label("orgs").optional(),
    read: z.number().int().positive().optional(),
    list: z.enum(["explainers", "notes"]).optional(),
    /**
     * Where it first ran, as a Markdown link (`[Medium](https://…)`), or the name alone when no
     * copy is online: the post says so, and points search engines at the original.
     */
    "first ran": text.optional(),
  }),
});

/** The folder a kind of entry keeps its entries' folders in: `professional/software`. */
const dirIn = (k: Kind): string => k.folder.replace(/\/<slug>$/, "");

/**
 * Every kind, in the order the Site manager lists them.
 */
export const KINDS: readonly Kind[] = [
  kind({
    name: "home",
    folder: "",
    shape: written,
    top: "art",
    media: true,
    page: true,
    facts: () => pageKeys,
  }),
  own("professional", "professional"),
  own("software list", dirIn(SOFTWARE)),
  own("research list", dirIn(RESEARCH)),
  own("speaking list", dirIn(TALK)),
  own("projects list", dirIn(PROJECT)),
  own("recipes list", ITEMS.recipe.folder),
  own("experiments list", ITEMS.experiment.folder),
  own("studio", "studio"),
  own("clients", ITEMS.gallery.folder),
  own("client terms", `${ITEMS.gallery.folder}/terms`),
  own("blog", "blog"),
  own("explainers", "blog/explainers"),
  own("notes", "blog/notes"),
  // Where else to find me: the site's profile links.
  own("about", "about", undefined, { heading: true, slots: ["find"] }),
  own("toolkit", "toolkit", () => ({
    /** When the list was last brought up to date, shown under the title. */
    updated: text,
  })),
  own(
    "colophon",
    "colophon",
    () => ({
      /** The typefaces: each one's token, its name and what it sets. */
      faces: rows,
      /** The colors: each one's name and its value. */
      swatches: rows,
      /** What the site is built with: what it does, the tool, its icon and its address. */
      build: rows,
    }),
    // The typefaces and colors, then what the site is built with.
    { heading: true, slots: ["type", "build"] },
  ),
  own("privacy", "privacy", () => ({
    /** What the site keeps: each thing, why, and for how long. */
    collected: rows,
  })),
  own(
    "accessibility",
    "accessibility",
    () => ({
      /** When the statement was last reviewed, shown under the title. */
      reviewed: text,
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
    }),
    // Each of the statement's facts, under its own heading.
    { slots: ["target", "testing", "limitations", "report"] },
  ),
  own("not found", "404", undefined, { heading: true }),
  own("link expired", "link-expired", undefined, { heading: true }),
  EXPERIENCE,
  SOFTWARE,
  RESEARCH,
  TALK,
  PROJECT,
  kind({
    name: "recipe",
    folder: `${ITEMS.recipe.folder}/<slug>`,
    shape: story,
    top: "side",
    cook: "recipe",
    media: true,
    page: true,
    nouns: { noun: "recipes", one: "recipe" },
    facts: (label) => ({
      course: label("recipes.course"),
      group: label("recipes.group").optional(),
      tags: z.array(label("recipes.tag")).default([]),
      video: text.optional(),
      gear: z.array(gearName).default([]),
    }),
  }),
  kind({
    name: "experiment",
    folder: `${ITEMS.experiment.folder}/<slug>`,
    shape: written,
    // No pictures or files until experiment pages show them (media-contract takes none either).
    media: false,
    page: true,
    nouns: { noun: "experiments", one: "experiment" },
    facts: (label) => ({
      tags: z.array(label("experiments.tag")).optional(),
      status: label("experiments.status"),
      /** One line: what I wanted to know. */
      question: text,
      /** What I tried, in Markdown. */
      setup: text,
      /** What happened, in Markdown. */
      result: text.optional(),
      /** Pages it goes with, by address. */
      related: z.array(address).optional(),
    }),
  }),
  ALBUM,
  POST,
  EXTERNAL,
];

/** What a kind's facts say of a label, for reading their shape alone: any words. */
const ANY_LABEL: LabelOf = () => z.string();

/** A key's schema without what only makes it optional or gives it a default. */
const bare = (schema: z.ZodType): z.ZodType =>
  schema instanceof z.ZodOptional || schema instanceof z.ZodDefault
    ? bare(schema.unwrap() as z.ZodType)
    : schema;

/** Every schema of a page's address: the plain one and those that say what kind of page it takes. */
const ADDRESSES: ReadonlySet<z.ZodType> = new Set([address, madeThere]);

/** The keys under facts, in any kind, whose items are addresses: a role's built, an experiment's related. */
export const ADDRESS_LISTS: ReadonlySet<string> = new Set(
  KINDS.flatMap((k) =>
    Object.entries(k.facts(ANY_LABEL)).flatMap(([key, schema]) => {
      const list = bare(schema as z.ZodType);
      return list instanceof z.ZodArray && ADDRESSES.has(list.element as z.ZodType) ? [key] : [];
    }),
  ),
);

/** A kind by its name. */
export const kindNamed = (name: string): Kind => {
  const found = KINDS.find((k) => k.name === name);
  if (!found) throw new Error(`no kind "${name}"`);
  return found;
};

/**
 * The folder a kind keeps its entries' folders in (`lab/recipes`), or its own page's folder.
 *
 * @param name The kind's name, such as `recipe`.
 */
export const dirOf = (name: string): string => dirIn(kindNamed(name));

/** A folder's address without slashes at either end: `lab/recipes/biscuits`, or `` for Home. */
const trim = (path: string): string => {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start += 1;
  while (end > start && path[end - 1] === "/") end -= 1;
  return path.slice(start, end);
};

/** The slug of an entry's folder: its last part. */
export const slugOf = (path: string): string => trim(path).split("/").at(-1) as string;

/**
 * The kind a folder holds, by its address and, where two kinds share a folder, its facts: a post
 * with a `source` is one published elsewhere.
 *
 * @param path The folder's address inside the content folder, such as `lab/recipes/biscuits`.
 * @param facts Its page's facts, as written.
 * @param pages The kinds of the pages of their own, by address, besides those {@link KINDS} holds.
 */
export const kindAt = (
  path: string,
  facts: Readonly<Record<string, unknown>> = {},
  pages: ReadonlyMap<string, Kind> = new Map(),
): Kind | undefined => {
  const at = trim(path);
  const single = pages.get(at) ?? KINDS.find((k) => k.folder === at && !k.folder.includes("<"));
  if (single) return single;
  const found = KINDS.filter((k) => {
    const base = dirIn(k);
    // A slug is a name of its own: never `.`, `..` or another folder's path.
    return (
      k.folder.endsWith("/<slug>") &&
      at.startsWith(`${base}/`) &&
      ID.test(at.slice(base.length + 1))
    );
  });
  if (found.length > 1)
    return found.find((k) => k.name === ("source" in facts ? "external" : "post"));
  return found[0];
};

/** A label check built from site.yaml's lists. */
export const labelsFrom =
  (site: Site): LabelOf =>
  (path) => {
    const list = valuesOf(site, path);
    return z
      .string()
      .refine((v) => list.includes(v), {
        error: (i) => `unknown ${path} label "${String(i.input)}"; add it to site.yaml's labels`,
      })
      .meta({ "x-labels": path });
  };

/**
 * A kind's strict schema of the model: the shared keys, its own keys and its layout.
 *
 * @param k The kind.
 * @param label The label check, from site.yaml.
 */
export const kindSchema = <F extends z.ZodRawShape>(k: Kind<F>, label: LabelOf) =>
  pageSchema(k.facts(label)).superRefine((page, ctx) => {
    const problem = k.refine?.(page as Record<string, unknown>);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** A page of a kind, as the model holds it once its schema has checked it. */
export type ModelOf<K extends Kind> = z.output<
  ReturnType<typeof kindSchema<ReturnType<K["facts"]>>>
>;

/** The keys a kind's own facts hold, as page.yaml writes them under facts. */
export const factKeys = (k: Kind, label: LabelOf): string[] => {
  const shared = new Set<string>(SHARED_KEYS);
  return Object.keys(k.facts(label)).filter((key) => !shared.has(key));
};

/** A hosted post's folder: its slug with the month it ran in front, `2023-03-<slug>`. */
const POST_FOLDER = /^blog\/posts\/(\d{4}-\d{2})-(.+)$/;

/**
 * The address the site shows a page folder at. Most folders are their address; a hosted post's
 * folder keeps its month in front of its slug, and the site shows it at `/blog/<slug>`.
 *
 * @param folder The folder, inside the content folder, such as `blog/posts/2023-03-a-post`.
 */
export const addressOf = (folder: string): string => {
  const at = trim(folder);
  const post = POST_FOLDER.exec(at);
  return post ? `/blog/${post[2] as string}` : `/${at}`;
};

/**
 * The page folder an address of the site shows, if any: what the Site manager's panel edits on the
 * page the site is showing.
 *
 * @param shown The page's address, with or without slashes at either end: `/studio/albums/antarctica/`.
 * @param folders Every page folder there is, inside the content folder (`` for Home).
 */
export const folderOf = (shown: string, folders: readonly string[]): string | undefined => {
  const at = trim(shown.split(/[?#]/)[0] as string);
  const found = folders.map(trim).find((f) => f === at || addressOf(f) === `/${at}`);
  // A picture's own page (`/studio/albums/antarctica/12`) shows its page's folder.
  const picture = /^(.+)\/\d+$/.exec(at)?.[1];
  return found ?? (picture === undefined ? undefined : folderOf(picture, folders));
};
