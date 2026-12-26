// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Builders for content in tests: each starts from a valid record and takes the
// fields a test cares about, so a test names only what it checks.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";
import { z } from "zod";
import {
  kindSchema,
  POST,
  RESEARCH,
  SOFTWARE,
  TALK,
  type Kind,
  type ModelOf,
} from "@markurtz/content/kinds";
import { content } from "../../src/lib/content";
import { readContent } from "../../src/lib/content/files";
import type { Experiment } from "../../src/lib/content/experiments";
import type { Content } from "../../src/lib/content/load";
import type {
  AlbumPage,
  ExternalPost,
  Film,
  HostedPage,
  Image,
  MediaRecord,
  Paper,
  Post,
  Project,
  ProjectPage,
  ProjectRecord,
  Repo,
  Talk,
  RecordFile,
  Work,
} from "../../src/lib/content/schema";

let real: Content | undefined;

/** The repo's own content, read once. */
export const repoContent = (): Content =>
  (real ??= readContent(resolve(dirname(fileURLToPath(import.meta.url)), "../../src/content")));

/** The repo's content with some collections or fields replaced. */
export const buildContent = (overrides: Partial<Content> = {}): Content => ({
  ...repoContent(),
  ...overrides,
});

/** A page of a kind as the site reads it (laid out its kind's way), any label taken. */
const modelOf = <K extends Kind>(kind: K, page: Record<string, unknown>): ModelOf<K> =>
  kindSchema(kind, () => z.string()).parse({ flow: kind.shape.flow, ...page }) as ModelOf<K>;

/** A talk with a recording. */
export const buildTalk = (overrides: Partial<Talk> = {}): Talk => ({
  // A built talk names no picture, so its model is the talk as pages read it.
  ...(modelOf(TALK, {
    title: "A talk",
    venue: "A venue",
    date: "2024",
    yt: "abcdefghijk",
    tags: ["talk"],
    org: "red-hat",
  }) as Omit<Talk, "id">),
  id: "a-talk",
  ...overrides,
});

/** An external post with a link to its original. */
export const buildPost = (overrides: Partial<Post> = {}): Post =>
  ({
    title: "A post",
    date: "2024-01-02",
    section: "professional",
    sub: "software",
    source: "A blog",
    url: "https://example.com/post",
    ...overrides,
  }) as Post;

/** A public repository. */
export const buildRepo = (overrides: Partial<Repo> = {}): Repo => ({
  ...modelOf(SOFTWARE, {
    title: "a-repo",
    repo: "someone/a-repo",
    summary: "Does a thing.",
    kind: "library",
    role: "Creator",
    lang: "Python",
    date: "2024",
    status: "Active",
    org: "red-hat",
  }),
  id: "a-repo",
  ...overrides,
});

/** A paper. */
export const buildPaper = (overrides: Partial<Paper> = {}): Paper => ({
  ...modelOf(RESEARCH, {
    kind: "Paper",
    title: "A paper",
    authors: "A. Author, **M. Kurtz**",
    venue: "A venue 2024",
    date: "2024",
    links: { arXiv: "https://arxiv.org/abs/0000.00000" },
    org: "red-hat",
  }),
  id: "a-paper",
  ...overrides,
});

/** A Lab project, as one of its parts shows it. */
export const buildProject = (overrides: Partial<Project> = {}): Project => ({
  order: 1,
  slug: "a-project",
  title: "A project",
  desc: "A project.",
  year: 2024,
  img: null,
  type: "woodworking",
  tags: [],
  gear: [],
  sub: "builds",
  views: ["builds"],
  ...overrides,
});

/** A project as its loader makes it from src/content/lab/projects/<slug>/page.yaml (`buildProject` is the loaded shape). */
export const buildProjectRecord = (overrides: Partial<ProjectRecord> = {}): ProjectRecord =>
  ({
    slug: "a-thing",
    title: "A thing",
    desc: "A thing.",
    year: 2020,
    tags: [],
    gear: [],
    build: {},
    body: "Built.",
    order: 1,
    ...overrides,
  }) as ProjectRecord;

/**
 * A post hosted here, as its collection holds it: its folder (date and slug) and its page document,
 * checked.
 */
export const buildHostedEntry = (
  id = "2026-02-a-post",
  overrides: Partial<HostedPage> = {},
): { id: string; data: HostedPage } => ({
  id,
  data: {
    ...modelOf(POST, {
      title: "A post",
      date: "2026-02-01",
      section: "professional",
      sub: "software",
    }),
    ...overrides,
  } as HostedPage,
});

/** A post published elsewhere, as src/content/posts/ holds it: its id (date and slug) and its data. */
export const buildPostEntry = (
  id = "2026-01-a-post",
  overrides: Partial<ExternalPost> = {},
): { id: string; data: ExternalPost } => ({
  id,
  data: {
    title: "A post",
    date: "2026-01-01",
    section: "professional",
    sub: "software",
    source: "A blog",
    ...overrides,
  } as ExternalPost,
});

/** A Studio album. */
export const buildWork = (overrides: Partial<Work> = {}): Work => ({
  order: 1,
  slug: "an-album",
  region: "Polar",
  title: "An album",
  place: "A place",
  year: 2024,
  dates: "Jan 1–7, 2024",
  camera: "A camera",
  editor: "An editor",
  moment: "A moment.",
  story: "A story.",
  kinds: ["photo"],
  photos: [],
  ...overrides,
});

/**
 * An album's page document, as `src/content/studio/albums/<slug>/page.yaml` holds it once checked.
 * Albums list newest first by `date`, so a test places one by its date.
 */
export const buildAlbumPage = (overrides: Partial<AlbumPage> = {}): AlbumPage =>
  ({
    title: "An album",
    summary: "A moment.",
    date: "2024-01-01",
    until: "2024-01-07",
    tags: ["photo"],
    region: "Polar",
    place: "A place",
    camera: "A camera",
    editor: "An editor",
    intro: "A story.",
    flow: "time",
    sections: [],
    blocks: [],
    ...overrides,
  }) as AlbumPage;

/** An album's collection entry: its folder's name and its page document. */
export const albumEntry = (slug: string, overrides: Partial<AlbumPage> = {}) => ({
  id: slug,
  data: buildAlbumPage(overrides),
});

/** A project's page document, as `src/content/lab/projects/<slug>/page.yaml` holds it once checked. */
export const buildProjectPage = (overrides: Partial<ProjectPage> = {}): ProjectPage =>
  ({
    title: "A thing",
    summary: "A thing.",
    date: "2020",
    type: "woodworking",
    tags: [],
    gear: [],
    build: {},
    intro: "Built.",
    flow: "time",
    sections: [],
    blocks: [],
    ...overrides,
  }) as ProjectPage;

/** A project's collection entry: its folder's name and its page document. */
export const projectEntry = (slug: string, overrides: Partial<ProjectPage> = {}) => ({
  id: slug,
  data: buildProjectPage(overrides),
});

/** A picture in an item's media record, ready for its page. */
export const buildRecordFile = (overrides: Partial<RecordFile> = {}): RecordFile => ({
  n: 1,
  kind: "image",
  name: "IMG_0001.jpg",
  fingerprint: "0123abcd".repeat(8),
  version: "0123abcd",
  width: 2400,
  height: 1600,
  widths: [480, 960, 1600, 2400],
  alt: "A photo.",
  license: "CC BY-NC 4.0",
  preview: "data:image/webp;base64,UklGRg==",
  ...overrides,
});

/** An item's media record: an album's, with no files unless given. */
export const buildRecord = (overrides: Partial<MediaRecord> = {}): MediaRecord => ({
  kind: "album",
  order: "time",
  next: Math.max(0, ...(overrides.files ?? []).map((f) => f.n)) + 1,
  files: [],
  runs: [],
  ...overrides,
});

/** An album's record holding one film and nothing else, as a collection entry. */
export const filmRecord = (slug: string, duration = "1:00") => ({
  id: `studio/albums/${slug}`,
  data: buildRecord({
    files: [buildRecordFile({ kind: "video", duration, widths: undefined, copies: [1080] })],
  }),
});

/** A photo on the media host. */
export const buildImage = (overrides: Partial<Image> = {}): Image => ({
  key: "studio/an-album/01",
  width: 2400,
  height: 1600,
  widths: [480, 960, 1600, 2400],
  version: "0123abcd",
  alt: "A photo.",
  license: "CC BY-NC 4.0",
  preview: "data:image/webp;base64,UklGRg==",
  ...overrides,
});

/** A film on the media host. */
export const buildFilm = (overrides: Partial<Film> = {}): Film => ({
  key: "studio/an-album/film",
  width: 1920,
  height: 1080,
  copies: [1080],
  version: "0123abcd",
  ...overrides,
});

/** A film still to come: no item's record holds one, so tests add it to the media list. */
export const PLANNED_FILM = "studio/albums/antarctica/film";

/**
 * Adds the film still to come to the site's media list for the rest of the test file, once. It
 * shows its drawing and has no video.
 */
export const addPlannedFilm = (): string => {
  const films = content.media.films as Film[];
  if (!films.some((f) => f.key === PLANNED_FILM))
    films.push({ key: PLANNED_FILM, width: 960, height: 540, copies: [], placeholder: true });
  return PLANNED_FILM;
};

/**
 * Adds photos or films to the site's own media list until the test finishes, for code that reads
 * `content.media` directly.
 */
export const withMedia = (more: { images?: Image[]; films?: Film[] }): void => {
  const images = content.media.images as Image[];
  const films = content.media.films as Film[];
  const [i, f] = [images.length, films.length];
  images.push(...(more.images ?? []));
  films.push(...(more.films ?? []));
  onTestFinished(() => {
    images.splice(i);
    films.splice(f);
  });
};

/** An experiment: a question and a setup, no result yet written, an empty written page. */
export const buildExperiment = (overrides: Partial<Experiment> = {}): Experiment => ({
  slug: "four-bit",
  title: "Does 4-bit hold up?",
  date: "2026-11",
  year: 2026,
  status: "Done",
  tags: [],
  question: "Q",
  setup: "S",
  related: [],
  layout: { flow: "written", sections: [], blocks: [] },
  ...overrides,
});
