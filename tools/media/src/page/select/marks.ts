// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a picture's tile carries beyond where it is: whether a collected change or a waiting
 * suggestion names it, and why it needs a look. Worked out for every picture at once, so a
 * bulk change over thousands of pictures costs one pass.
 *
 * @module
 */

import type { AlbumId, Change, Picture, PictureRef } from "../api.ts";
import { label } from "../model.ts";
import { statusOf } from "../store/media.ts";

/** What the collected changes say of one picture. */
export interface Touched {
  /** An edit waits for it. */
  readonly changed: boolean;
  /** A suggestion waits for it. */
  readonly suggestion: boolean;
}

/** The keys a picture is known by: each file, its cloud copy, its fingerprint. */
const keysOf = (ref: PictureRef): string[] => [
  ...ref.files.map((f) => `file:${f}`),
  ...(ref.cloud ? [`cloud:${ref.cloud.album}#${ref.cloud.entry}`] : []),
  ...(ref.fingerprint === undefined ? [] : [`print:${ref.fingerprint}`]),
];

/** A picture's own keys. */
const ownKeys = (p: Picture): string[] =>
  keysOf({
    files: p.stack?.files.map((f) => f.file) ?? [],
    ...(p.cloud ? { cloud: p.cloud.ref } : {}),
    ...((p.stack?.fingerprint ?? p.cloud?.fingerprint) === undefined
      ? {}
      : { fingerprint: (p.stack?.fingerprint ?? p.cloud?.fingerprint) as string }),
  });

/** Which pictures the collected changes name, by picture id; a picture named by none is left out. */
export const touchedOf = (
  changes: readonly Change[],
  pictures: readonly Picture[],
): ReadonlyMap<string, Touched> => {
  const byKey = new Map<string, string>();
  for (const p of pictures) for (const k of ownKeys(p)) byKey.set(k, p.id);
  const out = new Map<string, Touched>();
  for (const change of changes)
    for (const target of change.targets)
      for (const k of keysOf(target.ref)) {
        const id = byKey.get(k);
        if (id === undefined) continue;
        const was = out.get(id) ?? { changed: false, suggestion: false };
        out.set(
          id,
          change.source === "suggestion" ? { ...was, suggestion: true } : { ...was, changed: true },
        );
      }
  return out;
};

/** Why a picture needs a look, if it does: blocked from its album, missing its pair, or its files disagree. */
export const warningOf = (p: Picture, album: AlbumId | undefined): string | undefined => {
  if (statusOf(p, album) === "blocked") {
    const why = p.stack?.standings.find((s) => s.to === album)?.why;
    return why?.length ? `Blocked: ${why.join(", ")}` : "Blocked";
  }
  if (p.stack?.alone) return label(p.stack.alone);
  if (p.stack?.disagree?.length)
    return `The sidecar and the export disagree on ${p.stack.disagree.join(", ")}`;
  return undefined;
};
