// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** book, in sections. */
export default {
  category: "sections",
  tags: ["book"],
  p: [
    "12,6.5 12,20.5",
    "~12,6.5 8,4.6 3,5",
    "3,5 3,18.5",
    "~3,18.5 8,18.6 12,20.5",
    "~12,6.5 16,4.6 21,5",
    "21,5 21,18.5",
    "~21,18.5 16,18.6 12,20.5",
  ],
  n: "3,5 21,5 3,18.5 21,18.5 12,20.5",
  m: "8,4.5 16,4.5 8,18.5 16,18.5",
  k: "12,6.5",
} satisfies Source;
