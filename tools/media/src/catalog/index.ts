// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The catalog group: items and their records. It makes items and changes their records, titles
 * and tags, and never needs the original files.
 *
 * @module
 */

import type { Group } from "../shared/args.ts";
import { historyCommand } from "./history.ts";
import { listCommand, showCommand } from "./list.ts";
import { newCommand } from "./new.ts";
import { draftCommand, liveCommand, setCommand } from "./set.ts";
import { tagsCommand } from "./tags.ts";

export const catalogGroup: Group = {
  name: "catalog",
  summary: "Make items and change their records (never needs the originals)",
  commands: [
    newCommand,
    listCommand,
    showCommand,
    setCommand,
    liveCommand,
    draftCommand,
    historyCommand,
    tagsCommand,
  ],
};
