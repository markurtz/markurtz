// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The meta group: fixes the facts inside files on this machine. It never takes a destination,
 * never goes online and never uploads.
 *
 * @module
 */

import type { Group } from "../shared/args.ts";
import { fixCommand } from "./fix.ts";
import { applyCommand, sheetCommand } from "./sheet.ts";
import { showCommand } from "./show.ts";

export const metaGroup: Group = {
  name: "meta",
  summary: "Fix the facts inside files on this machine (never uploads)",
  commands: [fixCommand, showCommand, sheetCommand, applyCommand],
};
