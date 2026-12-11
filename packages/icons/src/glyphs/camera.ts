// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** camera, in sections. */
export default {
  category: "sections",
  tags: ["camera", "studio"],
  p: [
    "3,7.5 7.5,7.5 9.5,4.5 14.5,4.5 16.5,7.5 21,7.5 21,19.5 3,19.5z",
    "~16.2,13.3 14.97,16.27 12,17.5 9.03,16.27 7.8,13.3 9.03,10.33 12,9.1 14.97,10.33z",
  ],
  n: "3,7.5 21,7.5 21,19.5 3,19.5",
  m: "9.5,4.5 14.5,4.5",
  k: "12,13.2",
} satisfies Source;
