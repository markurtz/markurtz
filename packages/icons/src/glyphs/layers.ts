// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** layers, in sections. */
export default {
  category: "sections",
  tags: ["layers", "software"],
  p: ["12,3.5 21,8 12,12.5 3,8z", "3,12.5 12,17 21,12.5", "3,17 12,21.5 21,17"],
  n: "12,3.5 3,8 21,8 3,17 21,17",
  m: "3,12.5 21,12.5 12,17 12,21.5",
  k: "12,12.5",
} satisfies Source;
