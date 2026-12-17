// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Watching the library's folders: a change to a file (Lightroom exporting, a job writing) tells
 * the page which folder changed, once things settle. The app's own cache and other hidden files
 * are not news.
 *
 * @module
 */

import { type FSWatcher, watch } from "node:fs";
import { dirname, join, sep } from "node:path";

/** How long a folder must be quiet before its change is news, in ms. */
export const SETTLE_MS = 300;

/**
 * Watches folders and everything beneath them.
 *
 * @param changed Hears each folder that changed.
 * @returns Stops watching.
 */
export const watchFolders = (
  folders: readonly string[],
  changed: (folder: string) => void,
): (() => void) => {
  const waiting = new Map<string, NodeJS.Timeout>();
  const watchers: FSWatcher[] = folders.map((root) =>
    watch(root, { recursive: true }, (_event, name) => {
      if (!name || name.split(sep).some((part) => part.startsWith("."))) return;
      const folder = dirname(join(root, name));
      clearTimeout(waiting.get(folder));
      waiting.set(
        folder,
        setTimeout(() => {
          waiting.delete(folder);
          changed(folder);
        }, SETTLE_MS),
      );
    }),
  );
  return () => {
    for (const w of watchers) w.close();
    for (const t of waiting.values()) clearTimeout(t);
  };
};
