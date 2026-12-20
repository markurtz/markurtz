// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A photo's dynamic range, a fact about its file rather than a state: HDR (a JPEG exported with a
 * gain map, which the site shows in HDR), SDR, or HDR not kept (an HDR file of another type, such
 * as a HEIC or AVIF, which goes to the site as SDR). A photo with local files takes its leader's;
 * a photo only on the site takes what was sent.
 *
 * @module
 */

import type { Picture } from "../api.ts";
import { typeOf } from "./attention.ts";
import type { Words } from "./states.ts";

/** A photo's dynamic range. */
export type Range = "hdr" | "sdr" | "lost";

/** The dynamic ranges, in order. */
export const RANGES: readonly Words<Range>[] = [
  { value: "hdr", name: "HDR", help: "Exported with HDR: HDR screens show it in HDR on the site." },
  { value: "sdr", name: "SDR", help: "Standard dynamic range." },
  {
    value: "lost",
    name: "HDR not kept",
    help: "An HDR file that isn't a JPEG with HDR: the site gets it as SDR.",
  },
];

/** What the right column says of an HDR file whose HDR doesn't reach the site. */
export const NOT_KEPT = "HDR not kept. Export a JPEG with HDR from Lightroom to keep it.";

/** A photo's dynamic range; none for a film, PDF or other file. */
export const rangeOf = (p: Picture): Range | undefined => {
  if (typeOf(p) !== "photo") return undefined;
  if (p.stack) return p.stack.range === "hdr" ? "hdr" : p.stack.range === "lost" ? "lost" : "sdr";
  return p.cloud?.hdr ? "hdr" : "sdr";
};
