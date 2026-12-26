// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Thumbnails of pictures only the cloud has: the smallest web copy on the media host for an
 * item's file, the grid size for a client gallery's photo. Each is fetched once and kept in the
 * local folder, so an album with no folder attached opens at once the second time.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { keys, PHOTO_ID } from "@markurtz/media-contract/gallery";
import { imageFile, posterFile } from "@markurtz/media-contract/files";
import { fileKey, type MediaRecord } from "@markurtz/media-contract/records";
import { itemOf } from "../../catalog/records.ts";
import { InputError } from "../../shared/job.ts";
import type { Storage } from "../../storage.ts";
import { writeWhole } from "../../shared/yaml.ts";
import { LOCAL_DIR } from "./local.ts";
import type { CloudRef } from "./types.ts";

/** Where cloud thumbnails come from. */
export interface ThumbSources {
  readonly records: readonly { readonly path: string; readonly record: MediaRecord }[];
  /** The media host's bucket. */
  readonly media: () => Storage;
  /** The client galleries' bucket. */
  readonly client: () => Storage;
  /** Where they are kept; the local folder's thumbs/ unless told. */
  readonly dir?: string;
}

/** A thumbnail kept here: its file and its media type. */
export interface CloudThumb {
  readonly file: string;
  readonly type: "image/webp" | "image/jpeg";
}

/** The bucket key of a picture's smallest copy, and its type. */
const keyOf = (
  ref: CloudRef,
  sources: ThumbSources,
): { storage: Storage; key: string; type: CloudThumb["type"]; preview?: string } => {
  const item = itemOf(ref.album);
  if (item.kind === "gallery") {
    // Only a photo's id goes into a key: a name with a folder in it would read another place.
    if (!PHOTO_ID.test(ref.entry)) throw new InputError(`${item.path} has no photo ${ref.entry}`);
    return {
      storage: sources.client(),
      key: keys.size(item.slug, "thumb", ref.entry),
      type: "image/webp",
    };
  }
  const record = sources.records.find((r) => r.path === item.path)?.record;
  const file = record?.files.find((f) => String(f.n) === ref.entry);
  if (!file) throw new InputError(`${item.path} has no file ${ref.entry}`);
  const at = fileKey(item.path, file.n);
  if (file.kind === "video")
    return { storage: sources.media(), key: posterFile(at, file.version), type: "image/jpeg" };
  const width = file.widths?.toSorted((a, b) => a - b)[0];
  if (width === undefined) throw new InputError(`${item.path}/${ref.entry} has no picture to show`);
  return {
    storage: sources.media(),
    key: imageFile(at, file.version, width),
    type: "image/webp",
    ...(file.preview && { preview: file.preview }),
  };
};

/** The bytes of a record's small blurred preview, a WebP data address. */
const previewBytes = (preview: string | undefined): Uint8Array | undefined =>
  preview === undefined
    ? undefined
    : Buffer.from(preview.slice(preview.indexOf(",") + 1), "base64");

/**
 * A cloud picture's thumbnail, fetched once and kept.
 *
 * When the host has no copy or can't be reached, a picture's blurred preview from its record
 * stands in.
 *
 * @throws InputError for a picture the cloud doesn't have, or one with no picture to show.
 */
export const cloudThumb = async (ref: CloudRef, sources: ThumbSources): Promise<CloudThumb> => {
  const { storage, key, type, preview } = keyOf(ref, sources);
  const dir = sources.dir ?? join(LOCAL_DIR, "thumbs");
  const name = createHash("sha256").update(`${storage.name}\n${key}`).digest("hex").slice(0, 32);
  const file = join(dir, `${name}.${type === "image/jpeg" ? "jpg" : "webp"}`);
  if (existsSync(file)) return { file, type };
  const bytes = await storage.bytes(key).catch(() => undefined);
  if (bytes) {
    writeWhole(file, bytes);
    return { file, type };
  }
  // The host can't be reached, or has no copy yet: the record's blurred preview stands in, kept
  // apart so the real copy is fetched the next time.
  const blurred = previewBytes(preview);
  if (!blurred) throw new InputError(`no copy in storage at ${key}`);
  const stand = join(dir, `${name}.preview.webp`);
  writeWhole(stand, blurred);
  return { file: stand, type: "image/webp" };
};
