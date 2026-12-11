// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** printer, in controls. */
export default {
  category: "controls",
  tags: ["printer"],
  p: [
    "6.5,17 3,17 3,9 21,9 21,17 17.5,17",
    "6.5,9 6.5,3.5 17.5,3.5 17.5,9",
    "6.5,14 17.5,14 17.5,20.5 6.5,20.5z",
  ],
  n: "3,9 21,9 6.5,20.5 17.5,20.5 6.5,3.5",
  m: "3,17 21,17 6.5,14 17.5,14",
  k: "17.5,3.5",
} satisfies Source;
