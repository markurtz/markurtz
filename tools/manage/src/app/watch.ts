// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Watching the library's folders: a change to a file (Lightroom exporting, a job writing) tells
 * the page which folder changed, once things settle. The app's own cache and other hidden files
 * are not news. A folder that is gone (a drive unplugged, a folder renamed) or can't be watched is
 * reported and looked for again every few seconds, and so is one that goes while watched: once it
 * is back it is watched again, and that is news too: files may have changed while it was away.
 *
 * @module
 */

import { existsSync, type FSWatcher, watch } from "node:fs";
import { dirname, join, sep } from "node:path";

/** How long a folder must be quiet before its change is news, in ms. */
export const SETTLE_MS = 300;

/** How often a folder that can't be watched is looked for again, in ms. */
export const RETRY_MS = 5000;

/**
 * Watches folders and everything beneath them.
 *
 * @param changed Hears each folder that changed.
 * @param moved Hears each library folder that can't be watched, stops being, or is back.
 * @returns Stops watching.
 */
export const watchFolders = (
  folders: readonly string[],
  changed: (folder: string) => void,
  moved: (folder: string) => void,
): (() => void) => {
  const waiting = new Map<string, NodeJS.Timeout>();
  const watchers = new Set<FSWatcher>();
  const retries = new Map<string, NodeJS.Timeout>();
  /** Reports a folder once, then looks for it until it can be watched again. */
  const lose = (root: string): void => {
    moved(root);
    retries.set(
      root,
      setInterval(() => {
        if (attach(root)) {
          clearInterval(retries.get(root));
          retries.delete(root);
          moved(root);
        }
      }, RETRY_MS),
    );
  };
  /** Watches a folder that is there and can be; false when it isn't or can't. */
  const attach = (root: string): boolean => {
    if (!existsSync(root)) return false;
    let w: FSWatcher;
    try {
      w = watch(root, { recursive: true }, (_event, name) => {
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
      });
    } catch {
      // The system refused the watch (too many open, a volume that can't be): the other folders
      // are still watched.
      return false;
    }
    w.on("error", () => {
      w.close();
      watchers.delete(w);
      lose(root);
    });
    watchers.add(w);
    return true;
  };
  for (const root of folders) if (!attach(root)) lose(root);
  return () => {
    for (const w of watchers) w.close();
    for (const t of waiting.values()) clearTimeout(t);
    for (const t of retries.values()) clearInterval(t);
  };
};
