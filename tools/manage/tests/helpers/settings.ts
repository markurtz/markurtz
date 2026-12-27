// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The local settings file as a test needs it: written as it would stand on disk, with nothing
// checked, so it can name a folder that is gone.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import type { Local } from "../../src/app/albums/local.ts";

/** Local settings with nothing in them. */
export const EMPTY: Local = { albums: {}, timeline: [] };

/** Writes a local settings file. */
export const saveLocal = (local: Local, file: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, stringify(local));
};

/** The folder an app with these settings keeps the edits held for Publish in. */
export const heldDir = (localFile: string): string => join(dirname(localFile), "held");
