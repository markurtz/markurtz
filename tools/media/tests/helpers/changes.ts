// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes against the stand-in server: what it keeps, and the window open with the
 * part that keeps the changes and the server's copy as one.
 *
 * @module
 */

import { act, waitFor } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, vi } from "vitest";
import { STALE } from "../../src/app/changes/types.ts";
import type { Collected, Picture, Stack } from "../../src/page/api.ts";
import { ChangesKeeper } from "../../src/page/changes/index.tsx";
import { ShellContext, type ShellServices } from "../../src/page/shell/context.ts";
import { Shell } from "../../src/page/shell/Shell.tsx";
import type { Store } from "../../src/page/store/store.ts";
import { ANT, showWith, testStore, TRIP_MEDIA } from "./page.ts";
import { tile, win } from "./window.ts";

/** What the stand-in server keeps of the changes now, and its stamp (counted up each write). */
export const server: { kept: Collected; stamp: number } = {
  kept: { changes: [], verdicts: {}, kept: [] },
  stamp: 0,
};

/** Routes that keep the changes, starting from what is given; a write from an old stamp fails. */
export const withChanges = (start: Partial<Collected> = {}): void => {
  lent.review.mockReset();
  lent.tell.mockReset();
  server.kept = { changes: [], verdicts: {}, kept: [], ...start };
  server.stamp = 0;
  win.routes["GET /changes"] = () => [200, { ...server.kept, stamp: String(server.stamp) }];
  win.routes["PUT /changes"] = ({ body }) => {
    const { stamp, ...kept } = body as Collected & { stamp: string };
    if (stamp !== String(server.stamp)) return [400, { error: `${STALE}: read them again` }];
    server.kept = kept;
    server.stamp += 1;
    return [200, { ...kept, stamp: String(server.stamp) }];
  };
};

/**
 * Lets the saves a test set going finish before the window is taken down, so none lands on the
 * next test's server. Call after `useWindow()`: hooks after a test run last first.
 */
export const useSettledSaves = (): void => {
  afterEach(async () => {
    await act(() => new Promise((done) => setTimeout(done, 60)));
  });
};

/** What the parts outside the window's own frame are lent: the review and toasts, as spies. */
export const lent = {
  review: vi.fn<ShellServices["review"]>(),
  tell: vi.fn<ShellServices["tell"]>(),
};

/**
 * The window, open on the trip album, with the changes kept on the server, and more parts beside
 * it (lent {@link lent}'s review and toasts).
 */
export const openKept = async (
  store: Store = testStore(ANT),
  ...more: ReactElement[]
): Promise<Store> => {
  showWith(
    store,
    createElement(
      ShellContext.Provider,
      { value: { ...lent, jobs: [], writes: 0 } },
      createElement(Shell),
      createElement(ChangesKeeper),
      ...more,
    ),
  );
  await waitFor(() => tile("a.jpg"));
  return store;
};

/** Makes the trip's picture of this name one nothing takes, and gives it. */
export const nothingTakes = (name: string): Picture => {
  const pictures = [...TRIP_MEDIA.pictures];
  const at = pictures.findIndex((p) => p.id.endsWith(`/${name}`));
  const was = pictures[at] as Picture;
  const now: Picture = { ...was, stack: { ...(was.stack as Stack), standings: [] } };
  pictures[at] = now;
  win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures }];
  return now;
};
