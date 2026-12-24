// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the foot's Publish does on a screen whose pages don't go live on the site: a client
 * gallery's is Send, which puts its photos in the client bucket. A screen sets it while it is
 * open and takes it off as it closes.
 *
 * @module
 */

import { useSyncExternalStore } from "react";

/** The foot's Publish in place of the site's: its word, and what it opens. */
export interface PublishAs {
  readonly label: string;
  readonly go: () => void;
}

let current: PublishAs | undefined;
const heard = new Set<() => void>();

/** Sets what the foot's Publish does, or gives it back to the site's Publish with none. */
export const setPublishAs = (next: PublishAs | undefined): void => {
  current = next;
  for (const tell of heard) tell();
};

/** What the foot's Publish does now, followed as it changes: none for the site's Publish. */
export const usePublishAs = (): PublishAs | undefined =>
  useSyncExternalStore(
    (tell) => {
      heard.add(tell);
      return () => heard.delete(tell);
    },
    () => current,
  );
