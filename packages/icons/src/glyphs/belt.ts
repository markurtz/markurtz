// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** tool belt with a hammer and a tape measure, in sections. */
export default {
  category: "sections",
  tags: ["belt", "toolkit", "tools"],
  p: [
    "2,4 22,4 22,7.5 2,7.5z",
    "6,7.5 6,17",
    "3,17 9,17 9,20.5 3,20.5z",
    "16,7.5 16,10",
    "~16,10 20.5,14.5 16,19 11.5,14.5 16,10",
  ],
  d: "16,14.5",
} satisfies Source;
