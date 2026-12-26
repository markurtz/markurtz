// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * AppleScript, for macOS's own file and folder pickers.
 *
 * @module
 */

import { run } from "../shared/program.ts";

/* v8 ignore start -- macOS only */
/** Runs an AppleScript and gives back what it returns. */
export const osascript = async (script: string): Promise<string> =>
  (await run("osascript", ["-e", script])).stdout;
/* v8 ignore stop */
