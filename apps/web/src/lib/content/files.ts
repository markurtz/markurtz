// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads `src/content/` the way the content collections do, for code that runs outside Astro: the
 * README generator and the tests. `src/content.config.ts` uses the same parsers and schemas, so
 * both see the same records.
 *
 * @module
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { parse } from "yaml";
import type { z } from "zod";

import {
  type AlbumPage,
  type HostedPage,
  type ProjectPage,
  labelsSchema,
  type Labels,
  type MediaRecord,
} from "./schema.ts";
import { folderOfRecord, pathOfFolder, recordSchema } from "@markurtz/media-contract/records";
import { dirOf } from "@markurtz/content/kinds";
import { SITE_NAME, type Site } from "@markurtz/content/site";
import { accessibilityOf, readOwnPage, toolkitOf } from "./static.ts";
import {
  readFolders,
  readSiteFile,
  RECORD_FOLDERS,
  recordOf,
  siteRaw,
  type FolderCollection,
} from "./short.ts";
import {
  assemble,
  collectionsOf,
  type PlainCollection,
  type Collections,
  type Content,
  type Entry,
} from "./load.ts";
import { ContentError } from "./problems.ts";

/** The content folder, relative to the repo. */
export const CONTENT_DIR = "src/content";

/** The labels (site.yaml's `labels`), which the record schemas are built from. */
export const readLabels = (root = CONTENT_DIR): Labels =>
  check(`${root}/${SITE_NAME}`, valuesOnly(siteRaw(root)["labels"]), labelsSchema);

/** site.yaml's labels with each `value: words` list as its values, as the record schemas take them. */
const valuesOnly = (labels: unknown): unknown =>
  labels && typeof labels === "object" && !Array.isArray(labels)
    ? Object.fromEntries(
        Object.entries(labels).map(([kind, lists]) => [
          kind,
          lists && typeof lists === "object" && !Array.isArray(lists)
            ? Object.fromEntries(
                Object.entries(lists).map(([name, list]) => [
                  name,
                  list && typeof list === "object" && !Array.isArray(list)
                    ? Object.keys(list)
                    : list,
                ]),
              )
            : lists,
        ]),
      )
    : labels;

/** Checks one value against a schema, or throws a ContentError naming the file and each key. */
const check = <S extends z.ZodType>(file: string, data: unknown, schema: S): z.infer<S> => {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new ContentError(
      file,
      result.error.issues.map((i) => `${i.path.map(String).join(".") || "the file"}: ${i.message}`),
    );
  return result.data;
};

/**
 * Parses a file's YAML, or throws a ContentError naming it.
 *
 * @param astro Read it as Astro's loader does, where an unquoted time is a date.
 */
const yamlOf = (file: string, astro = false): unknown => {
  try {
    return parse(readFileSync(file, "utf8"), astro ? { customTags: ["timestamp"] } : {});
  } catch (error) {
    // The YAML parser throws only Errors.
    throw new ContentError(file, [(error as Error).message]);
  }
};

/** The kind each page folder holds, by its folder. */
const KIND_OF_DIR: Readonly<Record<string, string>> = Object.fromEntries(
  ["album", "project", "recipe", "post"].map((kind) => [dirOf(kind), kind]),
);

/**
 * Every page document of a kind, checked, by its folder's name, as its content collection holds
 * them.
 *
 * @param site The site file.
 */
const readPageDocs = <T>(root: string, dir: string, site: Site): Entry<T>[] =>
  readFolders(root, dir, [KIND_OF_DIR[dir] ?? dir], site).map((folder) => ({
    id: folder.id,
    data: folder.page as T,
  }));

/** Every item's media record, checked, by its page path (`studio/albums/antarctica`). */
const readRecords = (root: string): Entry<MediaRecord>[] =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((f) => f.split(sep).join("/"))
    .toSorted()
    .flatMap((f) => {
      // Home's is at the top of the content folder; every other is in its page's folder.
      const folder = folderOfRecord(f);
      return folder === undefined
        ? []
        : [
            {
              id: pathOfFolder(folder),
              data: check(`${root}/${f}`, yamlOf(join(root, f), true), recordSchema),
            },
          ];
    });

/**
 * Reads and checks every collection.
 *
 * @param root The content folder.
 * @returns Every collection, each record checked against its schema.
 */
const readCollections = (root: string): Collections => {
  const site = readSiteFile(root);
  const records = (collection: PlainCollection): Entry<unknown>[] => {
    const name = collection as FolderCollection;
    const { dir, kinds, only } = RECORD_FOLDERS[name];
    return readFolders(root, dir, kinds, site)
      .filter(only)
      .map((folder) => ({
        id: folder.id,
        data: recordOf(folder),
      }));
  };
  const own = {
    toolkit: readOwnPage(root, "toolkit", site),
    accessibility: readOwnPage(root, "accessibility", site),
  };
  return collectionsOf({
    records,
    document: (name) =>
      name === "labels"
        ? readLabels(root)
        : name === "toolkit"
          ? toolkitOf(own.toolkit)
          : accessibilityOf(own.accessibility),
    albums: readPageDocs<AlbumPage>(root, dirOf("album"), site),
    projects: readPageDocs<ProjectPage>(root, dirOf("project"), site),
    hosted: readPageDocs<HostedPage>(root, dirOf("post"), site),
    media: readRecords(root),
    root,
  });
};

/** Every collection read and put together, as the site sees it. */
export const readContent = (root = CONTENT_DIR): Content => assemble(readCollections(root));
