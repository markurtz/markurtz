// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the shell lends every part inside it: opening the review of a previewed write (to files or
 * to the cloud), telling
 * the user something in a toast, and the jobs running.
 *
 * @module
 */

import { createContext, useContext } from "react";
import type { Change, CloudPreview, JobView, Previewed } from "../api.ts";
import type { Toast } from "../shared/Overlays.tsx";

/** The shell's services. */
export interface ShellServices {
  /** Opens the one review for a previewed write. */
  readonly review: (preview: Previewed) => void;
  /** Opens the review of a cloud edit; `sent`, the changes it came from, leave once written. */
  readonly cloud: (preview: CloudPreview, sent?: readonly Change[]) => void;
  /** Says something in a toast at the foot. */
  readonly tell: (toast: Omit<Toast, "id">) => void;
  /** The jobs running and lately done, newest first. */
  readonly jobs: readonly JobView[];
  /** How many writes the review has made: a part with an editor open closes it when this grows. */
  readonly writes: number;
}

/** The shell's services; a part used outside a shell gets ones that do nothing. */
export const ShellContext = createContext<ShellServices>({
  review: () => undefined,
  cloud: () => undefined,
  tell: () => undefined,
  jobs: [],
  writes: 0,
});

/** The shell's services. */
export const useShell = (): ShellServices => useContext(ShellContext);
