// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Builders for content in tests: each starts from a valid record and takes the
// fields a test cares about, so a test names only what it checks.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";
import { content } from "../../src/lib/content";
import { readContent } from "../../src/lib/content/files";
import type { Content } from "../../src/lib/content/load";
import type {
  ExternalPost,
  Film,
  HostedPost,
  Image,
  Paper,
  Post,
  Project,
  ProjectMake,
  ProjectRecord,
  Repo,
  Talk,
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

/** A talk with a recording. */
export const buildTalk = (overrides: Partial<Talk> = {}): Talk => ({
  order: 1,
  id: "a-talk",
  title: "A talk",
  venue: "A venue",
  year: 2024,
  yt: "abcdefghijk",
  tags: ["talk"],
  org: "red-hat",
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
  order: 1,
  id: "a-repo",
  owner: "someone",
  name: "a-repo",
  desc: "Does a thing.",
  kind: "library",
  role: "Creator",
  lang: "Python",
  year: 2024,
  status: "Active",
  tags: [],
  org: "red-hat",
  size: "s",
  logo: "none",
  ...overrides,
});

/** A paper. */
export const buildPaper = (overrides: Partial<Paper> = {}): Paper => ({
  order: 1,
  id: "a-paper",
  kind: "Paper",
  title: "A paper",
  authors: "A. Author, **M. Kurtz**",
  venue: "A venue 2024",
  year: 2024,
  links: [{ label: "arXiv", url: "https://arxiv.org/abs/0000.00000" }],
  tags: [],
  org: "red-hat",
  ...overrides,
});

/** How to make a Lab project: nothing written yet, with the site's licenses. */
export const buildMake = (overrides: Partial<ProjectMake> = {}): ProjectMake => ({
  sample: false,
  units: "imperial",
  license: { hardware: "CERN-OHL-P-2.0", software: "Apache-2.0", docs: "CC-BY-4.0" },
  cuts: [],
  files: [],
  materials: [],
  tools: [],
  sections: [],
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
  tags: [],
  sub: "builds",
  views: ["builds"],
  make: buildMake(),
  ...overrides,
});

/** A record in src/content/projects/, as the file holds it (`buildProject` is the loaded shape). */
export const buildProjectRecord = (overrides: Partial<ProjectRecord> = {}): ProjectRecord =>
  ({
    slug: "a-thing",
    title: "A thing",
    desc: "A thing.",
    year: 2020,
    tags: [],
    build: { text: "Built." },
    order: 1,
    ...overrides,
  }) as ProjectRecord;

/** A post hosted here, as a document collection's entry: its id (date and slug) and its data. */
export const buildHostedEntry = (
  id = "2026-02-a-post",
  overrides: Partial<HostedPost> = {},
): { id: string; data: HostedPost } => ({
  id,
  data: {
    title: "A post",
    date: "2026-02-01",
    lang: "en",
    section: "professional",
    sub: "software",
    ...overrides,
  } as HostedPost,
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
  version: "0123abcd",
  ...overrides,
});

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
