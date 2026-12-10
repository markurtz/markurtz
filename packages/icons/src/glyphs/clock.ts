// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** clock, in facts. */
export default {
  category: "facts",
  tags: ["clock"],
  p: [
    "~21,12 18.36,18.36 12,21 5.64,18.36 3,12 5.64,5.64 12,3 18.36,5.64z",
    "12,7 12,12 15.5,14.5",
  ],
  n: "12,3 21,12 12,21 3,12",
  m: "18.4,5.6 18.4,18.4 5.6,18.4 5.6,5.6",
  k: "12,12",
} satisfies Source;
