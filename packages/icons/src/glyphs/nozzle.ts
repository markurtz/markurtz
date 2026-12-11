// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { Source } from "../types.ts";

/** nozzle, in sections. */
export default {
  category: "sections",
  tags: ["nozzle", "designs"],
  p: ["8,3 16,3 16,8 12,12 8,8z", "4,16 20,16", "5.5,20.5 18.5,20.5"],
  n: "8,3 16,3 4,16 20,16 5.5,20.5 18.5,20.5",
  m: "8,8 16,8",
  k: "12,12",
} satisfies Source;
