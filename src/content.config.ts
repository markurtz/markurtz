// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The content collections. Records are one YAML file each in `content/<collection>/`, except the
 * posts, which stay one list; the labels, kit, accessibility statement and media list are single
 * documents. A file that breaks its schema fails the build with its name and key.
 *
 * @module
 */

import { defineCollection } from "astro:content";
import { file, glob } from "astro/loaders";

import {
  CONTENT_DIR,
  documentEntry,
  DOCUMENT_SCHEMAS,
  LISTS,
  listEntries,
  readLabels,
} from "./lib/content/files";
import { schemasFor, type DocumentCollection, type RecordCollection } from "./lib/content/schema";

const schemas = schemasFor(readLabels());

/** A collection of one YAML file per record, or of one list file. */
const records = (name: RecordCollection) =>
  defineCollection({
    loader: LISTS.has(name)
      ? file(`${CONTENT_DIR}/${name}.yaml`, { parser: listEntries })
      : glob({ pattern: "*.yaml", base: `./${CONTENT_DIR}/${name}` }),
    schema: schemas[name],
  });

/** A collection holding one document, named after its file. */
const document = (name: DocumentCollection) =>
  defineCollection({
    loader: file(`${CONTENT_DIR}/${name}.yaml`, { parser: documentEntry(name) }),
    schema: DOCUMENT_SCHEMAS[name],
  });

export const collections = {
  roles: records("roles"),
  education: records("education"),
  software: records("software"),
  research: records("research"),
  talks: records("talks"),
  workshop: records("workshop"),
  studio: records("studio"),
  posts: records("posts"),
  labels: document("labels"),
  uses: document("uses"),
  accessibility: document("accessibility"),
  media: document("media"),
};
