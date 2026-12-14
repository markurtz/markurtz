// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/** Other names the site uses for the same glyph. */
export const ALIASES = {
  professional: "briefcase",
  lab: "flask",
  projects: "caliper",
  recipes: "wok",
  experiments: "tubes",
  explainers: "board",
  notes: "note",
  studio: "camera",
  software: "layers",
  research: "file",
  speaking: "mic",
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
