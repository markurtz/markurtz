// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** rss, in sections. */
export default {
  category: "sections",
  tags: ["rss"],
  p: ["~5,11.5 9,12.6 11.9,15.5 13,19.5", "~5,4.5 10.7,5.6 15.6,8.9 18.9,13.8 20,19.5"],
  d: "5,19.5",
  n: "5,11.5 13,19.5 5,4.5 20,19.5 15.6,8.9",
  m: "10.7,5.6 18.9,13.8",
  k: "5,19.5",
} satisfies Source;
