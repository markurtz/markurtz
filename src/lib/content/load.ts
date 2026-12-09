// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Parses and checks the content files. Takes the files' text, so the site (through Vite's raw
 * imports) and the scripts (through the file system) share one loader.
 *
 * @module
 */

import { parse } from "yaml";
import type { z } from "zod";

import {
  accessibilitySchema,
  labelsSchema,
  mediaSchema,
  schemasFor,
  siteSchema,
  usesSchema,
  type Accessibility,
  type Media,
  type Paper,
  type Post,
  type Project,
  type Repo,
  type Role,
  type School,
  type Site,
  type Talk,
  type Uses,
  type Work,
} from "./schema.ts";
import { ytThumb } from "../youtube.ts";

/** The content file names, without `.yaml`. */
export const CONTENT_FILES = [
  "site",
  "labels",
  "roles",
  "education",
  "software",
  "research",
  "talks",
  "workshop",
  "studio",
  "posts",
  "uses",
  "accessibility",
  "media",
] as const;

/** One content file's name. */
export type ContentFile = (typeof CONTENT_FILES)[number];

/** Every content file, checked. */
export interface Content {
  readonly site: Site;
  readonly roles: readonly Role[];
  readonly education: readonly School[];
  readonly software: readonly Repo[];
  readonly research: readonly Paper[];
  readonly talks: readonly Talk[];
  readonly workshop: readonly Project[];
  readonly studio: readonly Work[];
  readonly posts: readonly Post[];
  readonly uses: Uses;
  readonly accessibility: Accessibility;
  readonly media: Media;
}

/** A content file that does not match its schema. The message names the file and the record. */
export class ContentError extends Error {
  /** The file, such as `content/software.yaml`. */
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

/** Names a record in an error: its id, slug or title when it has one, else its position. */
const recordName = (data: unknown, path: readonly PropertyKey[]): string => {
  if (!path.length) return "the file";
  const [first, ...rest] = path;
  const record =
    Array.isArray(data) && typeof first === "number"
      ? (data[first] as Record<string, unknown> | undefined)
      : undefined;
  const id = record && (record["id"] ?? record["slug"] ?? record["key"] ?? record["title"]);
  const head =
    typeof first === "number"
      ? `record ${first + 1}${typeof id === "string" ? ` (${id})` : ""}`
      : String(first);
  return [head, ...rest.map(String)].join(".");
};

/** Parses one file's YAML and checks it, or throws a ContentError naming the file and record. */
const check = <S extends z.ZodType>(name: string, source: string, schema: S): z.infer<S> => {
  const file = `content/${name}.yaml`;
  let data: unknown;
  try {
    data = parse(source);
  } catch (error) {
    throw new ContentError(file, [error instanceof Error ? error.message : String(error)]);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ContentError(
      file,
      result.error.issues.map((issue) => `${recordName(data, issue.path)}: ${issue.message}`),
    );
  }
  return result.data;
};

/** Fails when two records in one file share an id. */
const unique = (file: string, values: readonly string[]): void => {
  const seen = new Set<string>();
  const dupes = values.filter((v) => (seen.has(v) ? true : (seen.add(v), false)));
  if (dupes.length)
    throw new ContentError(
      `content/${file}.yaml`,
      dupes.map((d) => `"${d}" is used twice`),
    );
};

/** Throws when a file's references found missing items. */
const missing = (file: string, issues: string[]): void => {
  if (issues.length) throw new ContentError(`content/${file}.yaml`, issues);
};

/**
 * Parses and checks every content file, and the references between them: a role's highlights, a
 * project's or work's images, and a work's film must all exist.
 *
 * @param read Returns one file's text by name.
 * @returns The checked content.
 */
export const loadContent = (read: (name: ContentFile) => string): Content => {
  const labels = check("labels", read("labels"), labelsSchema);
  const s = schemasFor(labels);
  const content: Content = {
    site: check("site", read("site"), siteSchema),
    roles: check("roles", read("roles"), s.roles),
    education: check("education", read("education"), s.education),
    software: check("software", read("software"), s.software),
    research: check("research", read("research"), s.research),
    talks: check("talks", read("talks"), s.talks),
    workshop: check("workshop", read("workshop"), s.workshop),
    studio: check("studio", read("studio"), s.studio),
    posts: check("posts", read("posts"), s.posts),
    uses: check("uses", read("uses"), usesSchema),
    accessibility: check("accessibility", read("accessibility"), accessibilitySchema),
    media: check("media", read("media"), mediaSchema),
  };
  unique(
    "software",
    content.software.map((r) => r.id),
  );
  unique(
    "research",
    content.research.map((r) => r.id),
  );
  unique(
    "talks",
    content.talks.map((r) => r.id),
  );
  unique(
    "workshop",
    content.workshop.map((r) => r.slug),
  );
  unique(
    "studio",
    content.studio.map((r) => r.slug),
  );
  unique(
    "media",
    [...content.media.images, ...content.media.films].map((m) => m.key),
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
  missing(
    "roles",
    content.roles.flatMap((r) =>
      (r.built ?? [])
        .filter((b) => !ids[b.kind].has(b.id))
        .map((b) => `${r.id}: no ${b.kind} "${b.id}"`),
    ),
  );
  missing(
    "workshop",
    content.workshop
      .filter((w) => w.img && !images.has(w.img))
      .map((w) => `${w.slug}: no image "${w.img}" in media.yaml`),
  );
  missing("studio", [
    ...content.studio.flatMap((w) =>
      w.photos.filter((k) => !images.has(k)).map((k) => `${w.slug}: no image "${k}" in media.yaml`),
    ),
    ...content.studio
      .filter((w) => w.film && !films.has(w.film.key))
      .map((w) => `${w.slug}: no film "${w.film?.key}" in media.yaml`),
  ]);
  missing(
    "talks",
    content.talks
      .filter((k) => !ytThumb(`yt-${k.yt}`))
      .map((k) => `${k.id}: "${k.yt}" is not a YouTube video id`),
  );
  return content;
};
