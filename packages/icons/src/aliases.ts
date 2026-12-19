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
  research: "file",
  speaking: "mic",
  blog: "pen",
} as const satisfies Record<string, string>;
