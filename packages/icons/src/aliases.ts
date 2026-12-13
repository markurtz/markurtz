// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/** Other names the site uses for the same glyph. */
export const ALIASES = {
  professional: "briefcase",
  workshop: "try-square",
  studio: "camera",
  software: "layers",
  research: "file",
  speaking: "mic",
  builds: "bench",
  designs: "nozzle",
  blog: "pen",
  about: "user",
  toolkit: "belt",
  contact: "mail",
  clients: "lock",
  external: "arrow-up-right",
  place: "pin",
  date: "calendar",
  pinned: "star",
  theme: "sun",
  photo: "image",
  video: "film",
} as const satisfies Record<string, string>;
