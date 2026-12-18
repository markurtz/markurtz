// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What needs a look in an album, grouped by kind: each group's lines, and the pictures it is
 * about, so a click picks them.
 *
 * @module
 */

import { isPet, RELEASED } from "@markurtz/media-contract/tags";
import type { AlbumId, AlbumMedia, Picture } from "../api.ts";
import { label, lastName } from "../model.ts";
import { nameOf, statusOf } from "../store/media.ts";

/** One kind of warning. */
export interface WarningGroup {
  readonly id: string;
  readonly title: string;
  /** One line each, as it reads. */
  readonly lines: readonly string[];
  /** The pictures it is about, by id. */
  readonly pictures: readonly string[];
}

/** Whether a picture is a photo or a film, which need alt text and releases. */
const shown = (p: Picture): boolean => {
  const kind = p.stack?.files[0]?.kind ?? p.cloud?.kind;
  return (kind === "image" || kind === "video") && p.mark !== "leaving";
};

/** The people a picture names that no release covers. */
const unreleased = (p: Picture): string[] =>
  p.facts.release && RELEASED.has(p.facts.release) ? [] : p.facts.who.filter((w) => !isPet(w));

/** A group with each picture named once. */
const once = (g: WarningGroup): WarningGroup => ({ ...g, pictures: [...new Set(g.pictures)] });

/**
 * An album's warnings by kind, in the order they matter: what can't be sent, what a page would
 * show wrong, then what the folders say. Kinds with nothing are left out.
 *
 * @param moved What the move from the old settings couldn't keep, from its report.
 */
export const warningsOf = (
  media: AlbumMedia | undefined,
  album: AlbumId | undefined,
  moved: readonly string[] = [],
): WarningGroup[] => {
  const pictures = media?.pictures ?? [];
  const byFile = (file: string): string[] =>
    pictures.filter((p) => p.stack?.files.some((f) => f.file === file)).map((p) => p.id);
  const blocked = pictures.filter((p) => statusOf(p, album) === "blocked");
  const noAlt = pictures.filter((p) => shown(p) && !p.facts.alt);
  const noRelease = pictures.filter((p) => shown(p) && unreleased(p).length > 0);
  const disagree = pictures.filter((p) => p.stack?.disagree?.length);
  const groups: WarningGroup[] = [
    {
      id: "blocked",
      title: "Blocked",
      lines: blocked.map((p) => {
        const why = p.stack?.standings.find((s) => s.to === album)?.why ?? [];
        return `${nameOf(p)}${why.length ? `: ${why.join("; ")}` : ""}`;
      }),
      pictures: blocked.map((p) => p.id),
    },
    {
      id: "alt",
      title: "No alt text",
      lines: noAlt.map(nameOf),
      pictures: noAlt.map((p) => p.id),
    },
    {
      id: "release",
      title: "No release",
      lines: noRelease.map((p) => `${nameOf(p)} names ${unreleased(p).join(", ")}`),
      pictures: noRelease.map((p) => p.id),
    },
    {
      id: "duplicates",
      title: "Duplicates",
      lines: (media?.duplicates ?? []).map(
        (d) => `${d.files.map(lastName).join(", ")}: the same pixels`,
      ),
      pictures: (media?.duplicates ?? []).flatMap((d) => d.files.flatMap(byFile)),
    },
    {
      id: "disagree",
      title: "Files that disagree",
      lines: disagree.map(
        (p) =>
          `${nameOf(p)}: its files differ on ${(p.stack?.disagree ?? []).map(label).join(", ")}`,
      ),
      pictures: disagree.map((p) => p.id),
    },
    {
      id: "offline",
      title: "Folders offline",
      lines: (media?.offline ?? []).map((f) => `${f} isn't there: is its drive plugged in?`),
      pictures: [],
    },
    {
      id: "absent",
      title: "Only in the cloud",
      lines: (media?.absent ?? []).map((a) => `${a.name}: ${a.to} has it, no folder here does`),
      pictures: [],
    },
    {
      id: "read",
      title: "Can't be read",
      lines: [...(media?.problems ?? []), ...(media?.unsure ?? [])],
      pictures: [],
    },
    {
      id: "moved",
      title: "Not kept from the old settings",
      lines: moved,
      pictures: [],
    },
  ];
  return groups.filter((g) => g.lines.length > 0).map(once);
};
