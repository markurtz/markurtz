// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** try-square, in sections. */
export default {
  category: "sections",
  tags: ["try", "square", "workshop"],
  p: [
    "4,3.5 9,3.5 9,15 20.5,15 20.5,20 4,20z",
    "4,8 6.5,8",
    "4,12 6.5,12",
    "13,15 13,17.5",
    "16.5,15 16.5,17.5",
  ],
  n: "4,3.5 20.5,15 20.5,20 4,20",
  m: "9,3.5",
  k: "9,15",
} satisfies Source;
