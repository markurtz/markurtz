// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A folder's `.media.yaml`: where its files go and which ones never do. Sync reads it before it
 * matches files by fingerprint, and the app writes it.
 *
 * ```yaml
 * to:
 *   - item: studio/albums/antarctica
 *     select: 4+ stars, not private
 *   - item: studio/clients/lee-party
 * skip:
 *   - IMG_0412.jpg
 * ```
 *
 * `to` lists one or more items by page path (a client gallery's is `studio/clients/<name>`), each
 * with an optional select rule that overrides the item's own. `skip` names files, by name, that
 * never sync from this folder. A folder with no file of its own takes the nearest folder above's,
 * so `Exports/.media.yaml` also covers `Exports/Day 2/`.
 *
 * @module
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { itemOf } from "../catalog/records.ts";
import { InputError } from "../shared/job.ts";
import { parseRule } from "./select.ts";

/** The settings file's name, in each folder. */
export const SETTINGS_FILE = ".media.yaml";

/** A select rule, checked as one. */
const rule = z.string().refine(
  (text) => {
    try {
      parseRule(text);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'not a rule: use "N+ stars", "label <color>", "keyword <tag>" or "not <tag>"' },
);

/** An item's page path, checked as one. */
const item = z.string().refine(
  (path) => {
    try {
      itemOf(path);
      return true;
    } catch {
      return false;
    }
  },
  { message: "not an item's page path" },
);

/** The file's schema. */
export const settingsSchema = z.strictObject({
  to: z.array(z.strictObject({ item, select: rule.optional() })).default([]),
  skip: z.array(z.string().min(1)).default([]),
});

/** A folder's settings. */
export type FolderSettings = z.infer<typeof settingsSchema>;

/**
 * A folder's settings, checked; undefined when it has no file.
 *
 * @throws InputError naming each part that isn't right.
 */
export const readSettings = (folder: string): FolderSettings | undefined => {
  const file = join(folder, SETTINGS_FILE);
  if (!existsSync(file)) return undefined;
  const checked = settingsSchema.safeParse(parse(readFileSync(file, "utf8")) ?? {});
  if (!checked.success)
    throw new InputError(
      `${file}: ${checked.error.issues.map((i) => `${i.path.join(".") || "the file"}: ${i.message}`).join("; ")}`,
    );
  return checked.data;
};

/**
 * The settings that cover a folder: its own, else the nearest folder above's; undefined when none
 * has a file.
 *
 * @throws InputError naming each part of that file that isn't right.
 */
export const settingsFor = (folder: string): FolderSettings | undefined => {
  let at = folder;
  let own = readSettings(at);
  while (!own && dirname(at) !== at) {
    at = dirname(at);
    own = readSettings(at);
  }
  return own;
};

/**
 * Settings, checked.
 *
 * @throws InputError naming each part that isn't right.
 */
export const checkSettings = (settings: unknown): FolderSettings => {
  const checked = settingsSchema.safeParse(settings);
  if (!checked.success)
    throw new InputError(
      checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    );
  return checked.data;
};

/**
 * Writes a folder's settings, checked first; settings with nothing in them delete the file.
 *
 * @throws InputError naming each part that isn't right.
 */
export const writeSettings = (folder: string, settings: FolderSettings): void => {
  const file = join(folder, SETTINGS_FILE);
  const { to, skip } = checkSettings(settings);
  if (!to.length && !skip.length) {
    rmSync(file, { force: true });
    return;
  }
  writeFileSync(
    file,
    stringify({ ...(to.length ? { to } : {}), ...(skip.length ? { skip } : {}) }),
  );
};
