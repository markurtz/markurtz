// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Downloads: 3D, CAD and data files go up as they are, so only their fingerprint, size and media
 * type are worked out here. PDFs share the fingerprint, a sha256 of the whole file.
 *
 * @module
 */

import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { extname } from "node:path";

/** How a download is made: a new way would give every download a new address. */
export const MADE_FILE = "as-is";

/** A sha256 of a whole file, in hex, read in pieces so a large file isn't held in memory. */
export const fileHash = async (file: string): Promise<string> => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
};

/** A file's size in bytes. */
export const bytesOf = (file: string): number => statSync(file).size;

/** The media types of the downloads the site expects, by extension. */
const TYPES: Readonly<Record<string, string>> = {
  "3mf": "model/3mf",
  stl: "model/stl",
  step: "model/step",
  stp: "model/step",
  obj: "model/obj",
  dxf: "image/vnd.dxf",
  svg: "image/svg+xml",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  zip: "application/zip",
  pdf: "application/pdf",
};

/** A file's media type, from its extension: anything unknown is plain bytes. */
export const typeOf = (file: string): string =>
  TYPES[extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";

/** Files a folder may hold that are never meant to go up. */
const JUNK = /^(?:thumbs\.db|desktop\.ini|icon\r)$/i;

/** Whether a file is one of the system's own, never a download. */
export const isJunk = (name: string): boolean => JUNK.test(name);
