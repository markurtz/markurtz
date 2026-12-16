// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The sync group: the only one that sends files. `media sync <folder>` sends a folder's pictures
 * to its item; `media sync remove` takes named files out.
 *
 * @module
 */

import type { Group } from "../shared/args.ts";
import { removeCommand } from "./remove.ts";
import { sendCommand } from "./send.ts";

export const syncGroup: Group = {
  name: "sync",
  summary: "Send files to their items, and take named ones out (the only group that uploads)",
  commands: [sendCommand, removeCommand],
  default: "send",
};
