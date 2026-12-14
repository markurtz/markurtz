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
  DocumentCollection,
  Labels,
  Media,
  Paper,
  ExternalPost,
  HostedPost,
  Post,
  Project,
  ProjectRecord,
  RecordCollection,
  Repo,
  Role,
  School,
  Talk,
  Toolkit,
  Work,
} from "./schema.ts";
import { TAG_GROUPS, PROJECT_VIEWS, type ProjectView } from "./schema.ts";
import { gearIndex, gearIssues } from "../toolkit.ts";
import { ytThumb } from "../youtube.ts";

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
  readonly talks: readonly Entry<Talk>[];
  readonly projects: readonly Entry<ProjectRecord>[];
  readonly studio: readonly Entry<Work>[];
  readonly posts: readonly Entry<Post>[];
  readonly labels: Labels;
  readonly toolkit: Toolkit;
  readonly accessibility: Accessibility;
  readonly media: Media;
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
  readonly media: Media;
}

/** Where a collection's files are, for error messages. */
export const collectionPath = (name: RecordCollection | DocumentCollection): string =>
  !["posts", "roles", "education", "software", "research", "talks", "projects", "studio"].includes(
    name,
  )
    ? `src/content/${name}.yaml`
    : `src/content/${name}/`;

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
  if (issues.length) throw new ContentError(collectionPath(name), issues);
};

/**
 * Where posts live: an external post is a file (`<yyyy-mm>-<slug>.yaml`), a hosted post a folder
 * (`<yyyy-mm>-<slug>/index.mdx`); a folder starting with `_` is a template.
 */
export const POSTS_DIR = "posts";

/** A hosted post's slug: its folder's name without the `yyyy-mm-` in front. */
export const hostedSlug = (folder: string): string => folder.replace(/^\d{4}-\d{2}-/, "");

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
    ...external.map(({ id, data }) => ({ id, data: { ...data, order: 0 } as Post })),
    ...hosted.map(({ id, data: { lang: _lang, ...data } }) => ({
      id,
      data: { ...data, hosted: true, slug: hostedSlug(id), order: 0 } as Post,
    })),
  ]
    .toSorted((a, b) => b.data.date.localeCompare(a.data.date) || b.id.localeCompare(a.id))
    .map((e, i) => ({ id: e.id, data: { ...e.data, order: i + 1 } }));

const ordered = <T extends { readonly order: number }>(
  name: RecordCollection,
  entries: readonly Entry<T>[],
  key?: (data: T) => string | undefined,
): T[] => {
  fail(
    name,
    entries
      .filter((e) => key && key(e.data) !== undefined && key(e.data) !== e.id)
      .map((e) => `${e.id}.yaml: its id is "${key?.(e.data)}"; name the file after it`),
  );
  const seen = new Map<number, string>();
  fail(
    name,
    entries.flatMap((e) => {
      const other = seen.get(e.data.order);
      seen.set(e.data.order, e.id);
      return other ? [`${e.id} and ${other} both have order ${e.data.order}`] : [];
    }),
  );
  return entries.map((e) => e.data).toSorted((a, b) => a.order - b.order);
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
 * project's or work's images, a work's film and a talk's video must all exist.
 *
 * @param c Every collection, checked against its schema.
 * @returns The content pages read.
 */
export const assemble = (c: Collections): Content => {
  const content: Content = {
    site: site(),
    roles: ordered("roles", c.roles, (r) => r.id),
    education: ordered("education", c.education, (r) => r.id),
    software: ordered("software", c.software, (r) => r.id),
    research: ordered("research", c.research, (r) => r.id),
    talks: ordered("talks", c.talks, (r) => r.id),
    projects: ordered("projects", c.projects, (r) => r.slug).flatMap(projectViews),
    studio: ordered("studio", c.studio, (r) => r.slug),
    posts: ordered("posts", c.posts),
    toolkit: c.toolkit,
    accessibility: c.accessibility,
    media: c.media,
  };
  const seen = new Set<string>();
  fail(
    "media",
    [...content.media.images, ...content.media.films]
      .map((m) => m.key)
      .filter((k) => (seen.has(k) ? true : (seen.add(k), false)))
      .map((k) => `"${k}" is used twice`),
  );
  // Every tag is one from its group's list.
  fail(
    "media",
    [...content.media.images, ...content.media.films].flatMap((m) =>
      TAG_GROUPS.flatMap((g) =>
        (m.tags?.[g] ?? [])
          .filter((t) => !c.labels.media[g].includes(t))
          .map((t) => `${m.key}: unknown ${g} tag "${t}"; add it to src/content/labels.yaml`),
      ),
    ),
  );

  const keys = new Set(content.media.images.map((m) => m.key));
  // A `yt-` key is YouTube's own thumbnail, so it needs no entry in media.yaml.
  const images = { has: (key: string): boolean => keys.has(key) || ytThumb(key) !== undefined };
  const films = new Set(content.media.films.map((m) => m.key));
  const ids = {
    software: new Set(content.software.map((r) => r.id)),
    research: new Set(content.research.map((r) => r.id)),
    talk: new Set(content.talks.map((r) => r.id)),
  };
  fail(
    "roles",
    content.roles.flatMap((r) =>
      (r.built ?? [])
        .filter((b) => !ids[b.kind].has(b.id))
        .map((b) => `${r.id}: no ${b.kind} "${b.id}"`),
    ),
  );
  const gear = gearIndex(content.toolkit);
  fail("projects", [
    ...c.projects.flatMap((e) => projectProse(e.data).issues),
    ...c.projects.flatMap((e) => gearIssues(gear, e.data.gear).map((m) => `${e.data.slug}: ${m}`)),
    ...content.projects
      .filter((w) => w.img && !images.has(w.img))
      .map((w) => `${w.slug}: no image "${w.img}" in media.yaml`),
    // A project's views share its record, so its id is checked once.
    ...[...new Map(content.projects.map((w) => [w.slug, w.yt])).entries()].flatMap(([slug, yt]) =>
      badVideo(slug, yt),
    ),
  ]);
  fail("posts", postIssues(c.posts, images));
  const pending = new Set(content.media.images.filter((m) => m.placeholder).map((m) => m.key));
  fail("studio", [
    ...content.studio.flatMap((w) => badVideo(w.slug, w.yt)),
    // An album lists only its own photos, and only once they are uploaded: a planned photo stays
    // out of the album file, so the album shows the coming-soon picture until it has a real one.
    ...content.studio.flatMap((w) =>
      w.photos.flatMap((k) =>
        pending.has(k)
          ? [`${w.slug}: "${k}" has no uploaded file yet; leave it out until it does`]
          : k.startsWith("studio/") && !k.startsWith(`studio/${w.slug}/`)
            ? [`${w.slug}: "${k}" belongs to another album`]
            : [],
      ),
    ),
    ...content.studio.flatMap((w) =>
      w.photos.filter((k) => !images.has(k)).map((k) => `${w.slug}: no image "${k}" in media.yaml`),
    ),
    ...content.studio
      .filter((w) => w.film && !films.has(w.film.key))
      .map((w) => `${w.slug}: no film "${w.film?.key}" in media.yaml`),
  ]);
  fail(
    "talks",
    content.talks
      .filter((k) => k.yt !== undefined && !ytThumb(`yt-${k.yt}`))
      .map((k) => `${k.id}: "${k.yt}" is not a YouTube video id`),
  );
  return { ...content, studio: content.studio.map((w) => withMedia(w, content.media)) };
};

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
      .map(({ id, data }) => `${id}: no image "${data.img}" in media.yaml`),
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
        `${r.slug}.md: "## ${head}" isn't a heading for a later part of it, in order; ${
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
const projectViews = (r: ProjectRecord): Project[] => {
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
    };
    return Object.assign({}, shared, rest, {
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
 * An album as its pages show it: its photos, which the checks hold to uploaded ones, and its film
 * once that is uploaded. One shown as a YouTube video with no photo of its own shows the video's
 * thumbnail; one with nothing shows a single coming-soon placeholder. Only an album with a film can
 * have no photos: its pages lead with the film.
 */
const withMedia = (w: Work, media: Content["media"]): Work => {
  const planned = media.films.find((m) => m.key === w.film?.key)?.placeholder === true;
  const film = planned ? undefined : w.film;
  const { photos } = w;
  const { film: _, ...rest } = w;
  return {
    ...rest,
    ...(film ? { film } : {}),
    photos: photos.length || film ? photos : w.yt ? [`yt-${w.yt}`] : [COMING_SOON],
  };
};
