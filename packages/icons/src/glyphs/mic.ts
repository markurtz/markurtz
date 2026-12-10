// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** mic, in sections. */
export default {
  category: "sections",
  tags: ["mic", "speaking"],
  p: [
    "~9,6 12,3 15,6 15,11 12,14 9,11z",
    "~5.5,10.5 6.6,14.2 12,17.4 17.4,14.2 18.5,10.5",
    "12,17.4 12,21",
    "8,21 16,21",
  ],
  n: "5.5,10.5 18.5,10.5 8,21 16,21",
  m: "9,5 15,5 8,16 16,16",
  k: "12,17.2",
} satisfies Source;
