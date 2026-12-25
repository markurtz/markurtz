// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The still drawings a photo or film stands for until its file is uploaded: one for albums, one
 * for films, one for builds and one for designs. Link previews use them; pages show the animated
 * coming-soon drawings instead (lib/card-art.ts).
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import album from "../assets/placeholders/album.svg";
import build from "../assets/placeholders/build.svg";
import design from "../assets/placeholders/design.svg";
import film from "../assets/placeholders/film.svg";
import recipe from "../assets/placeholders/recipe.svg";
import { content } from "./content";

/** The kinds of placeholder drawing. */
export type PlaceholderKind = "album" | "film" | "build" | "design" | "recipe";

/** Each drawing, imported so it gets a hashed name and a missing file fails the build. */
export const PLACEHOLDERS: Readonly<Record<PlaceholderKind, ImageMetadata>> = {
  album,
  film,
  build,
  design,
  recipe,
};

/** Where the drawings live, from the repo root, for reading them at build. */
const DIR = "src/assets/placeholders";

/**
 * Which drawing a key shows. A film or its poster shows the film; a recipe's photo shows the wok; a Lab project's photo shows the build,
 * or the design for a project with only a design; anything else is an album photo.
 */
export const placeholderKind = (key: string): PlaceholderKind => {
  // A film's key is its file's number in its record, like a photo's, so the films list says.
  if (content.media.films.some((f) => f.key === key || `${f.key}-poster` === key)) return "film";
  if (key.startsWith("lab/recipes/")) return "recipe";
  const project = /^lab\/projects\/([^/]+)\//.exec(key)?.[1];
  if (project === undefined) return "album";
  const views = new Set(content.projects.filter((w) => w.slug === project).map((w) => w.sub));
  return views.has("designs") && !views.has("builds") ? "design" : "build";
};

/** The drawing a key shows, as an image. */
export const placeholderImage = (key: string): ImageMetadata => PLACEHOLDERS[placeholderKind(key)];

/** The album drawing's file: what a preview shows when nothing says which drawing fits. */
export const ALBUM_PLACEHOLDER_FILE = `${DIR}/album.svg`;

/** The drawing a key shows, as a file from the repo root. */
export const placeholderFile = (key: string): string => `${DIR}/${placeholderKind(key)}.svg`;
