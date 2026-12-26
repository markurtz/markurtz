// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Needs you's pictures: for each page with a folder of pictures here, how many are blocked and
 * why, and how many best guesses wait to be checked. Only the pictures can say it, judged as the
 * Pictures row judges them (held edits applied), so the panel reads each page's pictures in turn
 * when Needs you opens.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import type { AlbumList } from "../../app/albums/list.ts";
import type { AlbumMedia } from "../../app/albums/types.ts";
import type { Need, NeedsPage } from "../needs.ts";
import { readJson } from "./api.ts";
import { guessesOf } from "./places/guesses.ts";
import { GALLERIES, heldFor, loadHeld, media, withHeld } from "./pictures/model.ts";
import { guessed, needsPlace, stateOf } from "./pictures/shape.ts";
import { NEEDED_WORDS as W } from "./words.ts";

/** One thing the pictures need, as Needs you lists it. */
export interface PictureNeed {
  readonly address: string;
  readonly title: string;
  readonly row: "pictures";
  readonly message: string;
  readonly kind: "blocked" | "guess";
}

/** What one page's pictures need: its pictures blocked by why, then its guesses to check. */
export const pictureNeedsOf = async (page: NeedsPage): Promise<PictureNeed[]> => {
  const [got] = await Promise.all([
    media<AlbumMedia>(`/albums/media?${new URLSearchParams({ id: page.album })}`, undefined, "GET"),
    loadHeld(page.album),
  ]);
  const held = heldFor(page.album);
  const pictures = got.pictures.map((p) => withHeld(p, held));
  const judge = { album: page.album, placed: needsPlace(page.album), wantsAlt: true };
  const states = pictures.map((p) => ({ p, s: stateOf(p, judge) }));
  const blocked = new Map<string, number>();
  for (const { s } of states)
    if (s.sync === "blocked") {
      const why = s.syncWhy ?? W.blockedWhy;
      blocked.set(why, (blocked.get(why) ?? 0) + 1);
    }
  const { address, title } = page;
  const out: PictureNeed[] = [...blocked].map(([why, n]) => ({
    address,
    title,
    row: "pictures",
    kind: "blocked",
    message: W.blocked(n, why),
  }));
  const going = states.filter(({ s }) => s.on).map(({ p }) => p);
  // Guesses that can't be read come back as none: the pictures held back are still said.
  const guesses = going.length ? await guessesOf(going) : new Map();
  const toCheck = going.filter((p) => guessed(guesses, p)).length;
  if (toCheck)
    out.push({ address, title, row: "pictures", kind: "guess", message: W.guesses(toCheck) });
  return out;
};

/** The pages whose pictures are read: each with a folder attached here, client galleries left out. */
export const pagesToRead = (pages: readonly NeedsPage[], list: AlbumList): NeedsPage[] => {
  const attached = new Set(
    list.albums.filter((a) => a.folders > 0 && !a.id.startsWith(GALLERIES)).map((a) => a.id),
  );
  return pages.filter((p) => attached.has(p.album));
};

/**
 * How long `changed` must rest before the pictures are read again, in ms: it moves with every
 * write and every file heard changing, and a read goes through every attached album.
 */
export const NEEDS_PAUSE_MS = 1500;

/**
 * What the pictures need across the site: read at once as the screen opens, and again once
 * `changed` has rested a while. A page that can't be read is skipped.
 */
export const usePictureNeeds = (
  changed: number,
): { readonly needs?: readonly PictureNeed[]; readonly reading: boolean } => {
  const [got, setGot] = useState<{ needs?: readonly PictureNeed[]; reading: boolean }>({
    reading: true,
  });
  const opened = useRef(false);
  useEffect(() => {
    let live = true;
    const first = !opened.current;
    const read = async (): Promise<void> => {
      const [pages, list] = await Promise.all([
        readJson<NeedsPage[]>("/needs/pages"),
        media<AlbumList>("/albums", undefined, "GET"),
      ]);
      const found: PictureNeed[] = [];
      for (const page of pagesToRead(pages, list)) {
        // oxlint-disable-next-line no-await-in-loop -- one page's pictures at a time, the machine's own
        const more = await pictureNeedsOf(page).catch(() => []);
        if (!live) return;
        found.push(...more);
        // The first read fills the list as it goes; a later one keeps the list shown until it is
        // whole, so it doesn't empty and fill again with every change.
        setGot((was) => (first ? { needs: [...found], reading: true } : { ...was, reading: true }));
      }
      if (live) setGot({ needs: found, reading: false });
    };
    const start = (): void =>
      void read().catch(() => live && setGot({ needs: [], reading: false }));
    // The first read is the screen's own; one after it waits out a run of changes.
    const timer = opened.current ? setTimeout(start, NEEDS_PAUSE_MS) : undefined;
    if (!opened.current) start();
    opened.current = true;
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // Read again for each write or change heard, which `changed` counts.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [changed]);
  return got;
};

/** Every need, the server's and the pictures', by page in the site's order (Home first). */
export const allNeeds = (
  site: readonly Need[],
  pictures: readonly PictureNeed[],
): (Need | PictureNeed)[] => {
  const addresses = [...new Set([...site, ...pictures].map((n) => n.address))].toSorted((a, b) =>
    a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b),
  );
  return addresses.flatMap((address): (Need | PictureNeed)[] =>
    (site.filter((n) => n.address === address) as (Need | PictureNeed)[]).concat(
      pictures.filter((n) => n.address === address),
    ),
  );
};
