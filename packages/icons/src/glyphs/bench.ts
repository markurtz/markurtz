// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** bench, in sections. */
export default {
  category: "sections",
  tags: ["bench", "builds"],
  p: ["3,6 21,6 21,10 3,10z", "6,10 6,20.5", "18,10 18,20.5", "6,16 18,16"],
  n: "3,6 21,6 6,20.5 18,20.5",
  m: "3,10 21,10 6,16 18,16",
  k: "12,16",
} satisfies Source;
