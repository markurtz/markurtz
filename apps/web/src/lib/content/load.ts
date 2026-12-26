// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Puts the checked collections together into the content pages read: records in their `order`, the
 * site's identity from `src/site.config.ts` and its English strings, and the references between
 * collections checked. The site gets the collections from Astro (`index.ts`); the scripts and tests
 * read the same files themselves (`files.ts`).
 *
 * @module
 */

import { siteConfig, type Profile } from "../../site.config.ts";
import { useTranslations } from "../../i18n/utils.ts";
import type {
  Accessibility,
  AlbumPage,
  DocumentCollection,
  Labels,
  Media,
  MediaRecord,
  Paper,
  ExternalPost,
  HostedPage,
  HostedPost,
  Post,
  PostIn,
  Project,
  ProjectPage,
  ProjectRecord,
  RecordCollection,
  Repo,
  Role,
  School,
  Talk,
  TalkIn,
  Toolkit,
  Work,
  WorkRecord,
} from "./schema.ts";
import { unreleased } from "@markurtz/media-contract/tags";
import { siteOrder } from "@markurtz/content/dates";
import { dirOf } from "@markurtz/content/kinds";
import { DOCUMENTS, RECORDS, TAG_GROUPS } from "./schema.ts";
import { gearIndex, gearIssues } from "../toolkit.ts";
import { ytThumb } from "../youtube.ts";
import { builtOf } from "../entries.ts";
import {
  albumRecords,
  hostedPost,
  layoutIssues,
  pagesOf,
  projectRecords,
  type PageOf,
} from "./pages.ts";
import { itemPath, parseItemPath } from "@markurtz/media-contract/records";
import {
  downloadsOf,
  lackedPicture,
  mediaOf,
  pictureKey,
  plansIssues,
  postPicture,
  withCover,
  withMedia,
  withPlans,
} from "./pictures.ts";
import { ContentError, MEDIA_RECORDS, type Report } from "./problems.ts";
import { projectProse, projectViews } from "./project-views.ts";
import { DRAFTS_SHOWN, draftPaths } from "./drafts.ts";

/** One record and the id its file gives it. */
export interface Entry<T> {
  readonly id: string;
  readonly data: T;
}

/** Every collection, each record checked against its schema. */
export interface Collections {
  readonly roles: readonly Entry<Role>[];
  readonly education: readonly Entry<School>[];
  readonly software: readonly Entry<Repo>[];
  readonly research: readonly Entry<Paper>[];
  readonly talks: readonly Entry<TalkIn>[];
  readonly projects: readonly Entry<ProjectRecord>[];
  readonly studio: readonly Entry<WorkRecord>[];
  readonly posts: readonly Entry<PostIn>[];
  readonly labels: Labels;
  readonly toolkit: Toolkit;
  readonly accessibility: Accessibility;
  /** Each item's media record, by its page path. */
  readonly media: readonly Entry<MediaRecord>[];
  /** Albums', projects' and hosted posts' layouts, for the page checks; none when left out. */
  readonly pages?: readonly PageOf[];
  /**
   * The page paths of drafts the collections left out (a build reads no draft), of every kind:
   * their media records are left out with them.
   */
  readonly drafts?: readonly string[];
}

/** The site's identity with its English words, as the pages read it. */
export interface Site {
  readonly name: string;
  readonly description: string;
  readonly url: string;
  readonly menu: readonly { readonly label: string; readonly path: string }[];
  readonly more: readonly { readonly label: string; readonly path: string }[];
  readonly profiles: readonly Profile[];
}

/** Every collection, put together. */
export interface Content {
  readonly site: Site;
  readonly roles: readonly Role[];
  readonly education: readonly School[];
  readonly software: readonly Repo[];
  readonly research: readonly Paper[];
  readonly talks: readonly Talk[];
  readonly projects: readonly Project[];
  readonly studio: readonly Work[];
  readonly posts: readonly Post[];
  readonly toolkit: Toolkit;
  readonly accessibility: Accessibility;
  /** Every picture and film the pages show: the live items' files (Home's are the site's own). */
  readonly media: Media;
  /** Each live item's media record, by its page path. Drafts are left out. */
  readonly records: ReadonlyMap<string, MediaRecord>;
  /** The page paths of drafts, in a media record or a page document: no page shows them. */
  readonly drafts: ReadonlySet<string>;
}

/** Where a collection's files are, for error messages. */
export const collectionPath = (name: RecordCollection | DocumentCollection): string =>
  name === "studio"
    ? "src/content/studio/albums/"
    : name === "projects"
      ? "src/content/lab/projects/"
      : ["posts", "roles", "education", "software", "research", "talks"].includes(name)
        ? `src/content/${name}/`
        : `src/content/${name}.yaml`;

/**
 * Where external posts live, one file each (`<yyyy-mm>-<slug>.yaml`). A hosted post is a folder
 * under `blog/posts/` (`<yyyy-mm>-<slug>/page.yaml`, its words its body rows); a folder starting
 * with `_` is a template.
 */
export const POSTS_DIR = "posts";

/** A hosted post's slug: its folder's name without the `yyyy-mm-` in front. */
export const hostedSlug = (folder: string): string => folder.replace(/^\d{4}-\d{2}-/, "");

/** The record collections that are one record a file: all but the two built from pages. */
export type PlainCollection = Exclude<RecordCollection, "projects" | "studio">;
export const PLAIN: readonly PlainCollection[] = RECORDS.filter(
  (name): name is PlainCollection => name !== "projects" && name !== "studio",
);

/**
 * What a reader of the content hands over, before it is put together: Astro's collections in a
 * build, the files themselves outside one (the README's blocks, the Site manager, the tests).
 */
export interface Sources {
  /** One record collection's entries, as its files hold them. */
  readonly records: (name: PlainCollection) => readonly Entry<unknown>[];
  /** One single-document collection's document. */
  readonly document: (name: DocumentCollection) => unknown;
  /** The album, project and hosted post pages, each by its folder. */
  readonly albums: readonly Entry<AlbumPage>[];
  readonly projects: readonly Entry<ProjectPage>[];
  readonly hosted: readonly Entry<HostedPage>[];
  /** Each item's media record, by its page path. */
  readonly media: readonly Entry<MediaRecord>[];
  /** The content folder, for the drafts a build leaves out. */
  readonly root: string;
}

/**
 * Every collection, from whichever reader read it. This is the one list of what the site's
 * content is made of: a build and the tools outside it differ only in the reader they pass.
 *
 * @param from The reader's entries.
 */
export const collectionsOf = (from: Sources): Collections => {
  const records = Object.fromEntries(
    RECORDS.map((name) => [
      name,
      name === "projects"
        ? projectRecords(from.projects)
        : name === "studio"
          ? albumRecords(from.albums)
          : name === "posts"
            ? mergePosts(
                from.records(name) as Entry<ExternalPost>[],
                from.hosted.map(({ id, data }) => ({ id, data: hostedPost(data, id) })),
              )
            : from.records(name),
    ]),
  );
  const documents = Object.fromEntries(DOCUMENTS.map((name) => [name, from.document(name)]));
  return {
    ...(records as unknown as Pick<Collections, RecordCollection>),
    ...(documents as Pick<Collections, DocumentCollection>),
    media: from.media,
    pages: [
      ...pagesOf(dirOf("album"), from.albums),
      ...pagesOf(dirOf("project"), from.projects),
      ...pagesOf(dirOf("post"), from.hosted),
    ],
    drafts: draftPaths(from.root),
  };
};

/**
 * The external and hosted posts as one list, newest first (by file name within a date), each with
 * its place as its order.
 *
 * @param external The external posts' files, by file name.
 * @param hosted The hosted posts' front matter, by folder.
 */
export const mergePosts = (
  external: readonly Entry<ExternalPost>[],
  hosted: readonly Entry<HostedPost>[],
): Entry<Post>[] =>
  [
    // A post known only by its month is listed on the first of it.
    ...external.map(({ id, data }) => ({
      id,
      data: (data.date.length === 7
        ? { ...data, date: `${data.date}-01`, monthOnly: true, order: 0 }
        : { ...data, order: 0 }) as Post,
    })),
    ...hosted.map(({ id, data }) => ({
      id,
      data: { ...data, hosted: true, slug: hostedSlug(id), order: 0 } as Post,
    })),
  ]
    .toSorted((a, b) => b.data.date.localeCompare(a.data.date) || b.id.localeCompare(a.id))
    .map((e, i) => ({ id: e.id, data: { ...e.data, order: i + 1 } }));

/** A list's entries in the site's order (or another), each with its place in it as its order. */
const ordered = <T extends object>(
  entries: readonly Entry<T>[],
  by: (a: T, b: T) => number = (a, b) =>
    siteOrder(a as Readonly<Record<string, unknown>>, b as Readonly<Record<string, unknown>>),
): (T & { readonly order: number })[] =>
  entries
    .map((e) => e.data)
    .toSorted(by)
    .map((data, i) => Object.assign({}, data, { order: i + 1 }));

/** Sorts records that already have a place of their own. */
const byPlace = (a: { readonly order: number }, b: { readonly order: number }): number =>
  a.order - b.order;

/** The site's identity in English. */
const site = (): Site => {
  const t = useTranslations("en");
  const link = ({ label, path }: { label: Parameters<typeof t>[0]; path: string }) => ({
    label: t(label),
    path,
  });
  return {
    name: siteConfig.name,
    description: t("site.description"),
    url: siteConfig.url,
    menu: siteConfig.menu.map(link),
    more: siteConfig.more.map(link),
    profiles: siteConfig.profiles,
  };
};

/**
 * Puts the collections together and checks the references between them: a role's highlights, a
 * project's or album's media record, a post's image and a talk's video must all exist. Albums and
 * projects take their pictures, places and film from their media records; a draft, in its media
 * record or its page document, leaves its item out of every page.
 *
 * @param c Every collection, checked against its schema.
 * @param report Where to hand each problem instead of throwing it, so the dev server keeps serving.
 * @param showDrafts Whether drafts show: on the dev site.
 * @returns The content pages read.
 */
export const assemble = (
  c: Collections,
  report?: Report,
  showDrafts: boolean = DRAFTS_SHOWN,
): Content => {
  /** Throws the problems some checks found, or hands them on where `report` takes them. */
  const raise = (file: string, issues: readonly string[], collection?: string): void => {
    if (!issues.length) return;
    const error = new ContentError(file, issues);
    if (!report) throw error;
    report(error, collection);
  };
  const fail = (name: RecordCollection, issues: readonly string[]): void =>
    raise(collectionPath(name), issues, name);
  const failMedia = (issues: readonly string[]): void => raise(MEDIA_RECORDS, issues);
  // The dev site shows drafts; a build leaves them out.
  const drafts = new Set(
    showDrafts
      ? []
      : [
          ...c.media.filter((e) => e.data.draft).map((e) => e.id),
          ...(c.pages ?? []).filter((p) => p.draft).map((p) => p.path),
          ...(c.drafts ?? []),
        ],
  );
  // A draft's record, whether its record or its page.yaml says draft, goes nowhere a build writes:
  // no page, no media check, no redirect.
  const records = new Map(c.media.filter((e) => !drafts.has(e.id)).map((e) => [e.id, e.data]));
  // A draft left out at load has no page for its record to belong to.
  failMedia(recordIssues({ ...c, media: c.media.filter((e) => !drafts.has(e.id)) }));
  // A draft's page is checked where it shows: on the dev site, not in a build.
  failMedia(
    layoutIssues(
      (c.pages ?? []).filter((p) => !drafts.has(p.path)),
      new Map(c.media.map((e) => [e.id, e.data])),
    ),
  );
  const studio = ordered(c.studio, byPlace).filter((w) => !drafts.has(itemPath("album", w.slug)));
  const projects = ordered(c.projects, byPlace).filter(
    (w) => !drafts.has(itemPath("project", w.slug)),
  );
  const media = mediaOf(records, projects);
  const content: Content = {
    site: site(),
    roles: ordered(c.roles),
    education: ordered(c.education),
    software: ordered(c.software),
    research: ordered(c.research).map((p) => {
      const pdf = downloadsOf(records, "paper", p.id).find((d) => d.kind === "pdf");
      return pdf ? Object.assign({}, p, { pdf: pdf.href }) : p;
    }),
    talks: ordered(c.talks).map((k) => {
      const slides = downloadsOf(records, "talk", k.id).find((d) => d.kind === "pdf");
      // Its picture by its key, and its slides' address from its media record.
      return Object.assign({}, k, {
        img: pictureKey(records, itemPath("talk", k.id), k.img),
        ...(slides && { slides: slides.href }),
      }) as Talk;
    }),
    projects: projects
      .map((w) => withCover(withPlans(w, records), records))
      .flatMap((w) => {
        const downloads = downloadsOf(records, "project", w.slug);
        return projectViews(w).map((v) =>
          downloads.length ? Object.assign({}, v, { downloads }) : v,
        );
      }),
    studio: studio.map((w) => withMedia(w, records.get(itemPath("album", w.slug)))),
    posts: ordered(c.posts, byPlace)
      .filter((p) => !(p.hosted && p.slug && drafts.has(itemPath("post", p.slug))))
      .map(postPicture(records)),
    toolkit: c.toolkit,
    accessibility: c.accessibility,
    media,
    records,
    drafts,
  };
  // A page never names a person with no model release.
  failMedia(
    c.media.flatMap((e) =>
      e.data.files.flatMap((f) => {
        const who = unreleased(f);
        return who.length
          ? [
              `${e.id}/media.yaml: file ${f.n} names ${who.join(", ")} with no model release; set it in the file and sync it`,
            ]
          : [];
      }),
    ),
  );
  // Every tag is one from its group's list.
  failMedia(
    c.media.flatMap((e) =>
      e.data.files.flatMap((f) =>
        TAG_GROUPS.flatMap((g) =>
          (f.tags?.[g] ?? [])
            .filter((t) => !c.labels.media[g].includes(t))
            .map(
              (t) =>
                `${e.id}/media.yaml: file ${f.n} has an unknown ${g} tag "${t}"; add it to site.yaml's labels`,
            ),
        ),
      ),
    ),
  );

  const keys = new Set(media.images.map((m) => m.key));
  // A `yt-` key is YouTube's own thumbnail, so it needs no picture of its own.
  const images = { has: (key: string): boolean => keys.has(key) || ytThumb(key) !== undefined };
  const ids = {
    software: new Set(content.software.map((r) => r.id)),
    research: new Set(content.research.map((r) => r.id)),
    talk: new Set(content.talks.map((r) => r.id)),
    project: new Set(content.projects.map((w) => w.slug)),
  };
  const builtIssues = (list: readonly (Role | School)[]): string[] =>
    list.flatMap((r) =>
      builtOf(r.built).flatMap((b) =>
        b.kind === undefined
          ? [`${r.id}: facts.built: ${b.path} is no software, paper, talk or project`]
          : ids[b.kind].has(b.id)
            ? []
            : [`${r.id}: no ${b.kind} "${b.id}"`],
      ),
    );
  fail("roles", builtIssues(content.roles));
  fail("education", builtIssues(content.education));
  const gear = gearIndex(content.toolkit);
  fail("projects", [
    ...c.projects.flatMap((e) => projectProse(e.data).issues),
    ...plansIssues(projects, records),
    ...c.projects.flatMap((e) => gearIssues(gear, e.data.gear).map((m) => `${e.data.slug}: ${m}`)),
    // A project's views share its record, so its id is checked once.
    ...[...new Map(content.projects.map((w) => [w.slug, w.yt])).entries()].flatMap(([slug, yt]) =>
      badVideo(slug, yt),
    ),
  ]);
  fail("posts", [
    ...postIssues(
      c.posts.map((e) => ({ ...e, data: postPicture(content.records)(e.data) })),
      images,
    ),
    // A hosted post's own picture by number: its record has it (a draft post has no record here).
    ...c.posts
      .filter((e) => e.data.slug && !drafts.has(itemPath("post", e.data.slug)))
      .flatMap((e) =>
        lackedPicture(content.records, itemPath("post", e.data.slug ?? ""), e.data.img).map(
          (m) => `${e.id}: ${m}`,
        ),
      ),
  ]);
  fail(
    "studio",
    content.studio.flatMap((w) => badVideo(w.slug, w.yt)),
  );
  fail("talks", [
    ...c.talks.flatMap((e) =>
      lackedPicture(content.records, itemPath("talk", e.data.id), e.data.img).map(
        (m) => `${e.data.id}: ${m}`,
      ),
    ),
    ...content.talks
      .filter((k) => k.yt !== undefined && !ytThumb(`yt-${k.yt}`))
      .map((k) => `${k.id}: "${k.yt}" is not a YouTube video id`),
    ...content.talks
      .filter((k) => !(k.yt ?? k.event ?? k.slides))
      .map(
        (k) =>
          `${k.id}: a talk needs a video (yt), an event page (event) or slides (a PDF synced to its media record)`,
      ),
  ]);
  return content;
};

/**
 * What is wrong with the records as a whole: each must sit at a page path of its own kind, for an
 * item the site has. Client galleries' records live in the private bucket, never here.
 */
const recordIssues = (c: Collections): string[] => {
  const has: Partial<Record<MediaRecord["kind"], ReadonlySet<string>>> = {
    album: new Set(c.studio.map((e) => e.data.slug)),
    project: new Set(c.projects.map((e) => e.data.slug)),
    talk: new Set(c.talks.map((e) => e.data.id)),
    paper: new Set(c.research.map((e) => e.data.id)),
    post: new Set(c.posts.flatMap((e) => (e.data.slug ? [e.data.slug] : []))),
  };
  return c.media.flatMap(({ id, data }) => {
    const at = parseItemPath(id);
    if (!at) return [`${id}/media.yaml: not at an item's page path, such as studio/albums/<name>`];
    if (at.kind !== data.kind)
      return [`${id}/media.yaml: is a ${data.kind} record at a ${at.kind}'s path`];
    if (at.kind === "gallery")
      return [`${id}/media.yaml: client galleries' records live in the private bucket`];
    // A recipe and an experiment are checked against their own lists, which are read apart from
    // these collections.
    const items = has[at.kind];
    return items && !items.has(at.slug) ? [`${id}/media.yaml: no ${at.kind} "${at.slug}"`] : [];
  });
};

/**
 * The posts' own checks: every post image exists, no two hosted posts share an address once their
 * dates are dropped, and no external post is listed twice under one title.
 */
const postIssues = (
  posts: readonly Entry<Post>[],
  images: { has: (key: string) => boolean },
): string[] => {
  const twice = (
    key: (p: Post) => string | undefined,
    say: (k: string, a: string, b: string) => string,
  ) => {
    const seen = new Map<string, string>();
    return posts.flatMap(({ id, data }) => {
      const k = key(data);
      if (k === undefined) return [];
      const other = seen.get(k);
      seen.set(k, id);
      return other ? [say(k, other, id)] : [];
    });
  };
  return [
    ...posts
      .filter(({ data }) => data.img && !images.has(data.img))
      .map(({ id, data }) => `${id}: no image "${data.img}"`),
    ...twice(
      (p) => (p.hosted ? p.slug : undefined),
      (slug, a, b) => `${a} and ${b} would both be blog/${slug}/`,
    ),
    ...twice(
      (p) => (p.hosted ? undefined : p.title.trim().toLowerCase()),
      (_title, a, b) => `${a} and ${b} have the same title`,
    ),
  ];
};

/** A record's video id that YouTube's thumbnail address can't be made from. */
const badVideo = (owner: string, yt: string | undefined): string[] =>
  yt !== undefined && !ytThumb(`yt-${yt}`) ? [`${owner}: "${yt}" is not a YouTube video id`] : [];
