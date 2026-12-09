// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** terminal, in sections. */
export default {
  category: "sections",
  tags: ["terminal"],
  p: ["3,4 21,4 21,20 3,20z", "7,9 10.5,12 7,15", "12.5,15.5 17,15.5"],
  n: "3,4 21,4 21,20 3,20",
  m: "7,9 7,15 10.5,12",
  k: "17,15.5",
} satisfies Source;
