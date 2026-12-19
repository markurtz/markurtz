// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the bar along the foot held, now that the window has none. Unsaved edits, what needs
 * attention and tags live in the right column; paint's state shows over the pictures; Activity
 * and History open from the top bar. The quick tag keys and paint listen whatever is open, and the
 * site edits waiting to be copied to files are watched always ({@link Keepers}).
 *
 * @module
 */

import type { ReactNode } from "react";
import { useWaiting, Waiting } from "../changes/waiting.ts";
import { useTagKeys } from "../tags/index.tsx";
import "./dock.css";

export { HistoryDrawer } from "./History.tsx";
export { JobsDrawer } from "./Jobs.tsx";
export { CloudReview } from "./CloudReview.tsx";

/** Listens for the quick tag keys and paint, and watches the site edits waiting, always. */
export const Keepers = ({ children }: { readonly children: ReactNode }) => {
  useTagKeys();
  // Always on, so site edits written by the confirmation leave the waiting list whatever is open.
  const waiting = useWaiting();
  return <Waiting.Provider value={waiting}>{children}</Waiting.Provider>;
};
