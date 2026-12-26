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
  Download,
  Film,
  Image,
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
  WorkPlace,
  WorkRecord,
} from "./schema.ts";
import { unreleased } from "@markurtz/media-contract/tags";
import { siteOrder } from "@markurtz/content/dates";
import { DOCUMENTS, RECORDS, TAG_GROUPS, PROJECT_VIEWS, type ProjectView } from "./schema.ts";
import { gearIndex, gearIssues } from "../toolkit.ts";
import { ytThumb } from "../youtube.ts";
import { builtOf } from "../entries.ts";
import {
  albumRecords,
  hostedPost,
  layoutIssues,
  PAGE_DIRS,
  pagesOf,
  projectRecords,
  type PageOf,
} from "./pages.ts";
import {
  fileKey,
  coverFile,
  itemPath,
  parseItemPath,
  shownFiles,
  type ItemKind,
  type RecordFile,
} from "@markurtz/media-contract/records";
import { downloadFile } from "@markurtz/media-contract/files";
import { DRAFTS_SHOWN, draftPaths } from "./drafts.ts";
import { MEDIA_BASE } from "../env.ts";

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

/** Where the items' media records are, for error messages. */
export const MEDIA_RECORDS = "src/content/";

/** Where a collection's files are, for error messages. */
export const collectionPath = (name: RecordCollection | DocumentCollection): string =>
  name === "studio"
    ? "src/content/studio/albums/"
    : name === "projects"
      ? "src/content/lab/projects/"
      : ["posts", "roles", "education", "software", "research", "talks"].includes(name)
        ? `src/content/${name}/`
        : `src/content/${name}.yaml`;

/** Content that does not hold together. The message names the file and the record. */
export class ContentError extends Error {
  /** The file or folder, such as `src/content/software/`. */
  readonly file: string;
  /** One line per problem. */
  readonly issues: readonly string[];

  /** @param file The file. @param issues One line per problem. */
  constructor(file: string, issues: readonly string[]) {
    super(`${file} is not valid:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "ContentError";
    this.file = file;
    this.issues = issues;
  }
}

/** Throws when a collection's checks found problems. */
const fail = (name: RecordCollection | DocumentCollection, issues: string[]): void => {
  if (issues.length) raise(new ContentError(collectionPath(name), issues), name);
};

/** Where {@link assemble} hands its problems instead of throwing them, while it is given one. */
let reporting: Report | undefined;

/** Throws a problem, or hands it on while {@link assemble} was given somewhere to report it. */
const raise = (error: ContentError, collection?: string): void => {
  if (!reporting) throw error;
  reporting(error, collection);
};

/**
 * Takes the problems {@link assemble} finds, in place of throwing the first: the dev server's way.
 *
 * @param error The problem, its file and its lines.
 * @param collection The collection its lines name entries of, when they do.
 */
export type Report = (error: ContentError, collection?: string) => void;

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
      ...pagesOf(PAGE_DIRS.albums, from.albums),
      ...pagesOf(PAGE_DIRS.projects, from.projects),
      ...pagesOf(PAGE_DIRS.posts, from.hosted),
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
  name: RecordCollection,
  entries: readonly Entry<T>[],
  key?: (data: T) => string | undefined,
  by: (a: T, b: T) => number = (a, b) =>
    siteOrder(a as Readonly<Record<string, unknown>>, b as Readonly<Record<string, unknown>>),
): (T & { readonly order: number })[] => {
  fail(
    name,
    entries
      .filter((e) => key && key(e.data) !== undefined && key(e.data) !== e.id)
      .map((e) => `${e.id}.yaml: its id is "${key?.(e.data)}"; name the file after it`),
  );
  return entries
    .map((e) => e.data)
    .toSorted(by)
    .map((data, i) => Object.assign({}, data, { order: i + 1 }));
};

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
  reporting = report;
  try {
    return assembled(c, showDrafts);
  } finally {
    reporting = undefined;
  }
};

/** {@link assemble}'s work. */
const assembled = (c: Collections, showDrafts: boolean): Content => {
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
  const studio = ordered(
    "studio",
    c.studio,
    (r) => r.slug,
    (a, b) => a.order - b.order,
  ).filter((w) => !drafts.has(itemPath("album", w.slug)));
  const projects = ordered(
    "projects",
    c.projects,
    (r) => r.slug,
    (a, b) => a.order - b.order,
  ).filter((w) => !drafts.has(itemPath("project", w.slug)));
  const media = mediaOf(records, projects);
  const content: Content = {
    site: site(),
    roles: ordered("roles", c.roles, (r) => r.id),
    education: ordered("education", c.education, (r) => r.id),
    software: ordered("software", c.software, (r) => r.id),
    research: ordered("research", c.research, (r) => r.id).map((p) => {
      const pdf = downloadsOf(records, "paper", p.id).find((d) => d.kind === "pdf");
      return pdf ? Object.assign({}, p, { pdf: pdf.href }) : p;
    }),
    talks: ordered("talks", c.talks, (r) => r.id).map((k) => {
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
    posts: ordered("posts", c.posts, undefined, (a, b) => a.order - b.order)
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

/** Throws when the media records' checks found problems. */
const failMedia = (issues: string[]): void => {
  if (issues.length) raise(new ContentError(MEDIA_RECORDS, issues));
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

/** How a picture or film looks to the pages, from its file in an item's record. */
const imageOf = (path: string, f: RecordFile): Image => ({
  key: fileKey(path, f.n),
  // A picture that is not a draft has its size, widths, preview, alt text and license.
  width: f.width as number,
  height: f.height as number,
  widths: f.widths as number[],
  preview: f.preview,
  version: f.version,
  taken: f.taken,
  tags: f.tags,
  place: f.place,
  alt: f.alt,
  headline: f.headline,
  creator: f.creator,
  credit: f.credit,
  copyright: f.copyright,
  license: f.license,
  software: f.software,
  caption: f.caption,
  camera: f.camera,
  lens: f.lens,
  exposure: f.exposure,
  priority: f.priority,
  hdr: f.hdr,
});

/** A film as the pages see it: a film that is not a draft has its size, copies and length. */
const filmOf = (path: string, f: RecordFile): Film => {
  const { widths: _widths, hdr: _hdr, ...rest } = imageOf(path, f);
  return { ...rest, copies: f.copies as number[], duration: f.duration };
};

/** An item's PDFs and other downloads, in page order, each with its address on the media host. */
const downloadsOf = (
  records: ReadonlyMap<string, MediaRecord>,
  kind: ItemKind,
  slug: string,
): Download[] => {
  const path = itemPath(kind, slug);
  const record = records.get(path);
  return (record ? shownFiles(record) : []).flatMap((f) =>
    f.kind === "pdf" || f.kind === "file"
      ? [
          {
            href: new URL(downloadFile(fileKey(path, f.n), f.version, f.name), MEDIA_BASE).href,
            name: f.name,
            title: f.title,
            kind: f.kind,
            bytes: f.bytes as number,
            pages: f.pages,
          },
        ]
      : [],
  );
};

/** The size of the drawing a project shows until it has a picture. */
/** A placeholder picture: its key, and the size of the coming-soon drawing. */
const placeholder = (key: string): Image => ({
  key,
  placeholder: true,
  width: 800,
  height: 534,
  widths: [800],
});

/**
 * A picture named in facts as its key: a site picture (one of Home's) as named, or a file of the item's own by
 * number. A file still a draft (no alt text yet) is no picture yet, so the card shows its own.
 */
const pictureKey = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  img: number | string | undefined,
): string | undefined => {
  if (typeof img !== "number") return img;
  const file = records.get(path)?.files.find((f) => f.n === img);
  return file && !file.draft && file.kind === "image" ? fileKey(path, img) : undefined;
};

/** Why a picture named by number can't be one: its media record has no picture by it. */
const lackedPicture = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  img: number | string | undefined,
): string[] =>
  typeof img === "number" &&
  !records.get(path)?.files.some((f) => f.n === img && f.kind === "image")
    ? [`img ${img}: its media.yaml has no picture ${img}`]
    : [];

/** A post with its picture by its key: a hosted post's own file by number becomes its key. */
const postPicture =
  (records: ReadonlyMap<string, MediaRecord>) =>
  (p: PostIn): Post =>
    Object.assign({}, p, { img: pictureKey(records, itemPath("post", p.slug ?? ""), p.img) });

/** A project's picture: its record's cover, its video's thumbnail, or its placeholder drawing. */
const projectImage = (
  w: Pick<ProjectRecord, "slug" | "yt" | "covers">,
  records: ReadonlyMap<string, MediaRecord>,
): string => {
  const path = itemPath("project", w.slug);
  const record = records.get(path);
  const cover = record && coverFile(record, w.covers);
  if (cover) return fileKey(path, cover.n);
  return w.yt ? `yt-${w.yt}` : fileKey(path, 1);
};

/**
 * Every picture and film the pages show: each live item's shown files (Home's are the site's own,
 * such as the portrait), the coming-soon drawing an album with nothing yet shows, and the
 * placeholder drawing of each project with no picture yet.
 */
const mediaOf = (
  records: ReadonlyMap<string, MediaRecord>,
  projects: readonly ProjectRecord[],
): Media => {
  const files = [...records].flatMap(([path, r]) => shownFiles(r).map((f) => ({ path, f })));
  // A project with no picture of its own: no record, or one of only downloads or films.
  const placeholders = projects
    .filter((w) => {
      const record = records.get(itemPath("project", w.slug));
      return !w.yt && !(record && coverFile(record, w.covers));
    })
    .map((w) => placeholder(projectImage(w, records)));
  return {
    images: [
      { ...placeholder(COMING_SOON), height: 533 },
      ...files.filter(({ f }) => f.kind === "image").map(({ path, f }) => imageOf(path, f)),
      ...placeholders,
    ],
    films: files.filter(({ f }) => f.kind === "video").map(({ path, f }) => filmOf(path, f)),
  };
};

/**
 * A file a record shows by its number, as a download's address; none when the record lacks it or
 * keeps it a draft, which may not be on the media host.
 */
const fileHref = (
  records: ReadonlyMap<string, MediaRecord>,
  path: string,
  n: number,
): string | undefined => {
  const record = records.get(path);
  const f = record && shownFiles(record).find((file) => file.n === n);
  return f && new URL(downloadFile(fileKey(path, f.n), f.version, f.name), MEDIA_BASE).href;
};

/** A project whose plans are a file of its own, by number: that file's address on the media host. */
const withPlans = (w: ProjectRecord, records: ReadonlyMap<string, MediaRecord>): ProjectRecord => {
  const plans = w.design?.plans;
  if (typeof plans !== "number") return w;
  const href = fileHref(records, itemPath("project", w.slug), plans);
  return href ? { ...w, design: { ...w.design, plans: href } } : w;
};

/**
 * A project's plans that name a file its media record doesn't show: one it lacks, or a draft, as a
 * guide's step photo must be one its page shows.
 */
const plansIssues = (
  projects: readonly ProjectRecord[],
  records: ReadonlyMap<string, MediaRecord>,
): string[] =>
  projects.flatMap((w) => {
    const plans = w.design?.plans;
    if (typeof plans !== "number") return [];
    const path = itemPath("project", w.slug);
    if (fileHref(records, path, plans)) return [];
    const drafted = records.get(path)?.files.some((f) => f.n === plans && f.draft);
    return [
      `${w.slug}: design.plans: ${drafted ? `file ${plans} of its media.yaml is a draft` : `its media.yaml has no file ${plans}`}`,
    ];
  });

/** A project with its picture. */
const withCover = (
  w: ProjectRecord,
  records: ReadonlyMap<string, MediaRecord>,
): ProjectRecord & { img: string } => ({ ...w, img: projectImage(w, records) });

/** A record's video id that YouTube's thumbnail address can't be made from. */
const badVideo = (owner: string, yt: string | undefined): string[] =>
  yt !== undefined && !ytThumb(`yt-${yt}`) ? [`${owner}: "${yt}" is not a YouTube video id`] : [];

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

/** The block for each project part, by part. */
const VIEW_BLOCK = { builds: "build", designs: "design", code: "code" } as const;

/** The parts a project has: one for each of its build, design and code blocks, in that order. */
const viewsOf = (r: ProjectRecord): ProjectView[] => PROJECT_VIEWS.filter((v) => r[VIEW_BLOCK[v]]);

/**
 * A project's words, by part: the body before any `## ` heading is its first part's, and each
 * `## How I built it`, `## The plans` or `## The code` starts a later part's. Headings inside
 * fenced code don't count.
 *
 * @param r The project's record.
 * @returns Each part's words in Markdown, and what is wrong with the body.
 */
export const projectProse = (
  r: ProjectRecord,
): { texts: Partial<Record<ProjectView, string>>; issues: string[] } => {
  const t = useTranslations("en");
  const views = viewsOf(r);
  const heads = new Map(PROJECT_VIEWS.map((v) => [t(`lab.about.${v}`), v]));
  const texts: Partial<Record<ProjectView, string>> = {};
  const issues: string[] = [];
  let part: ProjectView | undefined = views[0];
  let lines: string[] = [];
  let fence: string | undefined;
  const close = (): void => {
    const words = lines.join("\n").trim();
    if (part && words) texts[part] = words;
    lines = [];
  };
  for (const line of (r.body ?? "").split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark.startsWith(fence))) fence = fence ? undefined : mark;
    const head = fence || mark ? undefined : /^ {0,3}## +(.*?)(?: +#+)? *$/.exec(line)?.[1];
    if (head === undefined) {
      lines.push(line);
      continue;
    }
    close();
    const next = heads.get(head);
    const at = (v: ProjectView | undefined): number => (v ? views.indexOf(v) : -1);
    if (next === undefined || at(next) < 1 || at(next) <= at(part)) {
      const allowed = views.slice(1).map((v) => `"## ${t(`lab.about.${v}`)}"`);
      issues.push(
        `${r.slug}/page.yaml: intro: "## ${head}" isn't a heading for a later part of it, in order; ${
          allowed.length
            ? `use ${allowed.join(" or ")}`
            : "with one part, write its words without a ## heading"
        }`,
      );
      part = undefined;
    } else part = next;
  }
  close();
  return { texts, issues };
};

/** A project's pages: one for each of its build, design and code, in that order. */
const projectViews = (r: ProjectRecord & { readonly img: string }): Project[] => {
  const { build, design, code, body: _body, ...shared } = r;
  const views = viewsOf(r);
  const { texts } = projectProse(r);
  return views.map((sub): Project => {
    // A project has a view only for a block it has.
    const block = { build, design, code }[VIEW_BLOCK[sub]] as NonNullable<
      typeof build | typeof design | typeof code
    >;
    const { link, status, ...rest } = block as typeof block & {
      link?: Project["ext"];
      status?: string;
      plans?: string | number;
    };
    // Plans by number are a file's address by now (withPlans); one with no file fails its check.
    if (typeof rest.plans === "number") delete rest.plans;
    return Object.assign({}, shared, rest as Omit<typeof rest, "plans"> & { plans?: string }, {
      sub,
      views,
      badge: status,
      ext: link,
      text: texts[sub],
    });
  });
};

/** The key of the one placeholder an album with no uploaded photos or film shows. */
export const COMING_SOON = "site/coming-soon";

/**
 * An album as its pages show it: its photos, places and film from its media record. One shown as a
 * YouTube video with no photo of its own shows the video's thumbnail; one with nothing shows a
 * single coming-soon placeholder. Only an album with a film can have no photos: its pages lead
 * with the film.
 */
const withMedia = (w: WorkRecord, record: MediaRecord | undefined): Work => {
  const path = itemPath("album", w.slug);
  const shown = record ? shownFiles(record) : [];
  const pictures = shown.filter((f) => f.kind === "image");
  const cover = record && coverFile(record, w.covers);
  // The cover leads; the rest follow in the record's order.
  const lead = cover ? [cover, ...pictures.filter((f) => f !== cover)] : pictures;
  const photos = lead.map((f) => fileKey(path, f.n));
  const video = shown.find((f) => f.kind === "video");
  const film = video && { key: fileKey(path, video.n), dur: video.duration ?? "0:00" };
  return {
    ...w,
    ...(film ? { film } : {}),
    ...(pictures.some((f) => f.place?.name ?? f.place?.town)
      ? { places: placesIn(path, pictures) }
      : {}),
    photos: photos.length || film ? photos : w.yt ? [`yt-${w.yt}`] : [COMING_SOON],
  };
};

/**
 * Where an album's photos were taken: one entry per named place or town, in the order the photos
 * first reach it.
 */
const placesIn = (path: string, pictures: readonly RecordFile[]): WorkPlace[] => {
  const byTown = new Map<string, WorkPlace & { photos: string[] }>();
  for (const f of pictures) {
    const town = f.place?.name ?? f.place?.town;
    if (!town) continue;
    const name = `${town}\u0000${f.place?.country ?? ""}`;
    const place = byTown.get(name) ?? {
      name: town,
      country: f.place?.country,
      pin: f.place?.pin,
      photos: [],
    };
    byTown.set(name, place);
    place.photos.push(fileKey(path, f.n));
  }
  return [...byTown.values()];
};
