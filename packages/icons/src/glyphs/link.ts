// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** link, in controls. */
export default {
  category: "controls",
  tags: ["link"],
  p: [
    "10.5,13.5 13.5,10.5",
    "~11,7 14,4 17.5,4 20,6.5 20,10 17,13",
    "~13,17 10,20 6.5,20 4,17.5 4,14 7,11",
  ],
  n: "14,4 20,10 10,20 4,14",
  m: "17.5,4 20,6.5 6.5,20 4,17.5 11,7 13,17",
  k: "13.5,10.5",
} satisfies Source;
