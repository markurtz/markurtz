// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** calendar, in facts. */
export default {
  category: "facts",
  tags: ["calendar", "date"],
  p: ["3.5,5 20.5,5 20.5,20.5 3.5,20.5z", "3.5,10 20.5,10", "8,2.5 8,6.5", "16,2.5 16,6.5"],
  d: "15.5,15.3",
  n: "3.5,5 20.5,5 20.5,20.5 3.5,20.5",
  m: "3.5,10 20.5,10",
  k: "15.5,15.3",
} satisfies Source;
