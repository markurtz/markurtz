// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The collected changes against the stand-in server: what it keeps, and the window open with the
 * part that keeps the changes and the server's copy as one.
 *
 * @module
 */

import { waitFor } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { vi } from "vitest";
import type { Collected, Picture, Stack } from "../../src/page/api.ts";
import { ChangesKeeper } from "../../src/page/changes/index.tsx";
import { ShellContext, type ShellServices } from "../../src/page/shell/context.ts";
import { Shell } from "../../src/page/shell/Shell.tsx";
import type { Store } from "../../src/page/store/store.ts";
import { ANT, showWith, testStore, TRIP_MEDIA } from "./page.ts";
import { tile, win } from "./window.ts";

/** What the stand-in server keeps of the changes now. */
export const server: { kept: Collected } = { kept: { changes: [], verdicts: {}, kept: [] } };

/** Routes that keep the changes, starting from what is given. */
export const withChanges = (start: Partial<Collected> = {}): void => {
  lent.review.mockReset();
  lent.tell.mockReset();
  server.kept = { changes: [], verdicts: {}, kept: [], ...start };
  win.routes["GET /changes"] = () => [200, server.kept];
  win.routes["PUT /changes"] = ({ body }) => {
    server.kept = body as Collected;
    return [200, server.kept];
  };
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
