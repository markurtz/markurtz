// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The first screen's body on a page with pictures: each section's card shows the rule it takes
 * pictures by, as chips, and the pictures it takes as thumbnails (as many as fit, then "+N"), its
 * count in the card's head; the body then ends with Everything else, the pictures no section took,
 * which its menu hides from the page or shows again.
 *
 * Every card of a page reads the page's pictures once between them.
 *
 * @module
 */

import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AlbumMedia, Picture } from "../../../app/albums/types.ts";
import type { PageView } from "../api.ts";
import { Card, Chip, Tip } from "../kit/parts.tsx";
import {
  GALLERIES,
  isOff,
  loadHeld,
  media,
  thumbOf,
  useKept,
  withHeld,
} from "../pictures/model.ts";
import { needsPlace, stateOf } from "../pictures/shape.ts";
import type { BodyPartProps, SectionMetaProps, SectionPartProps } from "../registry.ts";
import { focusBack, useFocusBack } from "./kept.ts";
import {
  albumOfPage,
  chipsOf,
  endOf,
  hasPictures,
  onPage,
  restHidden,
  type Seen,
  sectionsOf,
  splitRows,
  tookOf,
} from "./sections.ts";
import { SECTIONS } from "./words.ts";

/** The pictures read for each album at a version of its page, shared by the page's cards. */
const read = new Map<string, Promise<AlbumMedia>>();

/** Forgets the pictures read, for tests. */
export const forgetRead = (): void => read.clear();

/**
 * The pictures that go on the page (on the site, or ticked to go up, and not taken off it), read
 * once for each version of the
 * page, whichever card asks first; undefined until they are read, and when they can't be.
 */
export const usePagePictures = (page: PageView): readonly Picture[] | undefined => {
  const album = albumOfPage(page);
  const key = `${album}#${page.stamp}`;
  const [got, setGot] = useState<{ key: string; pictures: readonly Picture[] }>();
  // The edits held on this machine count before they are saved: a section by day, place or tag
  // takes a picture as it will be.
  const held = useKept(album).held;
  useEffect(() => {
    void loadHeld(album);
  }, [album]);
  useEffect(() => {
    let live = true;
    const asked =
      read.get(key) ??
      media<AlbumMedia>(`/albums/media?${new URLSearchParams({ id: album })}`, undefined, "GET");
    read.set(key, asked);
    asked
      .then(
        (m) => live && setGot({ key, pictures: m.pictures.filter((p) => !isOff(p) && onPage(p)) }),
      )
      // A page whose pictures can't be read shows its cards without them.
      .catch(() => read.delete(key));
    return () => {
      live = false;
    };
  }, [album, key]);
  // While a new version of the page is read, the album's last pictures stand: nothing open on
  // them (a picture, a list) closes and opens again with each write.
  const pictures = got?.key.startsWith(`${album}#`) ? got.pictures : undefined;
  return useMemo(
    () => pictures?.map((p) => ((p as Seen).view || held.length === 0 ? p : withHeld(p, held))),
    [pictures, held],
  );
};

/**
 * Whether a picture on the page still needs something before it can go up: as the sync judges it
 * once it serves one, else as the panel works it out from its facts as they will be.
 */
export const blockedOn = (page: PageView): ((p: Picture) => boolean) => {
  const album = albumOfPage(page);
  const wantsAlt = !album.startsWith(GALLERIES);
  const judge = { album, wantsAlt, placed: wantsAlt && needsPlace(album) };
  return (p) => {
    const standing = (p as Seen).standing;
    return standing ? standing.state === "blocked" : stateOf(p, judge).sync === "blocked";
  };
};

/** How many thumbnails of a size fit across a box, kept as the box's width changes. */
const useFit = (box: RefObject<HTMLElement | null>, each: number): number => {
  const [fit, setFit] = useState(6);
  useLayoutEffect(() => {
    const el = box.current;
    const measure = (): void => {
      const width = el?.getBoundingClientRect().width ?? 0;
      if (width > 0) setFit(Math.max(1, Math.floor(width / each)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [box, each]);
  return fit;
};

/** A thumbnail's width with the gap after it, in pixels (kit.css .k-strip). */
const THUMB = 40;

/** A strip of thumbnails as wide as its box, the last place saying "+N" for the rest. */
export const Strip = ({
  pictures,
  blocked,
}: {
  readonly pictures: readonly Picture[];
  /** Whether a picture still needs something: it has a red dot. */
  readonly blocked?: (p: Picture) => boolean;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const fit = useFit(box, THUMB);
  const shown = pictures.length > fit ? pictures.slice(0, fit - 1) : pictures;
  const more = pictures.length - shown.length;
  return (
    <div className="k-strip" ref={box}>
      {shown.map((p) => {
        const src = thumbOf(p);
        const pic = src ? (
          <img key={p.id} src={src} alt="" loading="lazy" decoding="async" />
        ) : (
          <span key={p.id} className="k-strip-none" />
        );
        return blocked?.(p) ? (
          <span key={p.id} className="k-strip-blocked" data-blocked="">
            {pic}
          </span>
        ) : (
          pic
        );
      })}
      {more > 0 ? <span className="k-strip-more">{`+${more}`}</span> : null}
    </div>
  );
};

/** A section's card on a page with pictures: its rule as chips, and the pictures it takes. */
export const SectionPreview = ({ page, n }: SectionPartProps) => {
  const pictures = usePagePictures(page);
  if (!hasPictures(page)) return null;
  const section = sectionsOf(page).find((s) => s.n === n);
  const chips = chipsOf(section?.rule);
  const took = pictures ? tookOf(page, pictures).sections.get(n) : undefined;
  if (chips.length === 0 && !took?.pictures.length) return null;
  return (
    <div className="k-section">
      {chips.length ? (
        <div className="k-rule" aria-label={SECTIONS.takes}>
          {chips.map((c) => (
            <Chip key={`${c.key}:${c.value ?? ""}`} icon={c.icon} title={c.title}>
              {c.words}
            </Chip>
          ))}
        </div>
      ) : null}
      {took?.pictures.length ? <Strip pictures={took.pictures} blocked={blockedOn(page)} /> : null}
    </div>
  );
};

/**
 * A section card's count: how many pictures it takes, once they are read and it takes any; else
 * its rows.
 */
export const SectionMeta = ({ page, n, fallback }: SectionMetaProps) => {
  const pictures = usePagePictures(page);
  const took = hasPictures(page) && pictures ? tookOf(page, pictures).sections.get(n) : undefined;
  if (!took?.pictures.length) return <>{fallback}</>;
  return <Counts pictures={took.pictures} blocked={blockedOn(page)} earlier={took.earlier} />;
};

/**
 * A card's count of its pictures, then how many still need something (in red, at a glance) and
 * how many its rule matched that an earlier section took first.
 */
const Counts = ({
  pictures,
  blocked,
  earlier = 0,
}: {
  readonly pictures: readonly Picture[];
  readonly blocked: (p: Picture) => boolean;
  readonly earlier?: number;
}) => {
  const needing = pictures.filter(blocked).length;
  return (
    <>
      {SECTIONS.pictures(pictures.length)}
      {needing ? (
        <span className="k-count-blocked">{` · ${SECTIONS.blocked(needing)}`}</span>
      ) : null}
      {earlier ? <span>{` · ${SECTIONS.earlier(earlier)}`}</span> : null}
    </>
  );
};

/** A card's menu button. */
const MENU = "button[aria-haspopup], button[aria-expanded]";

/**
 * Everything else: the body's closing card, always last, holding every picture no section took.
 * Its menu hides them from the page (`rest: hidden`) or shows them again.
 */
export const RestCard = ({ page, save, go }: BodyPartProps) => {
  const pictures = usePagePictures(page);
  // Hide and Show hand the focus back to its menu, across the reload the write brings.
  const toMenu = `${page.address}:rest`;
  const box = useFocusBack<HTMLDivElement>(toMenu, MENU);
  if (!hasPictures(page)) return null;
  const hidden = restHidden(page);
  const rest = pictures ? tookOf(page, pictures).rest : undefined;
  const byDay = rest ? splitRows(rest, "day") : [];
  const byPlace = rest ? splitRows(rest, "place") : [];
  // A split adds one titled section a day (or place) after the last, and opens the first.
  const split = (rows: readonly unknown[]): void => {
    const at = endOf(page);
    save([{ path: ["body", at], insert: rows }]);
    go({ name: "row", row: `body.${at}` });
  };
  return (
    <div className={hidden ? "card-box k-rest-hidden" : "card-box"} data-card="rest" ref={box}>
      <Card
        title={SECTIONS.rest}
        icon="image"
        rest
        meta={
          <>
            {hidden ? (
              SECTIONS.hidden
            ) : rest ? (
              <Counts pictures={rest} blocked={blockedOn(page)} />
            ) : null}
            <Tip text={hidden ? SECTIONS.restHidden : SECTIONS.restWhy} />
          </>
        }
        menu={[
          {
            label: hidden ? SECTIONS.show : SECTIONS.hide,
            icon: hidden ? "eye" : "off",
            onPick: () => {
              focusBack(toMenu, box.current, MENU);
              save([{ path: ["rest"], value: hidden ? undefined : "hidden" }]);
            },
          },
          ...(byDay.length
            ? [{ label: SECTIONS.splitDay, icon: "calendar" as const, onPick: () => split(byDay) }]
            : []),
          ...(byPlace.length
            ? [{ label: SECTIONS.splitPlace, icon: "pin" as const, onPick: () => split(byPlace) }]
            : []),
        ]}
      >
        {rest?.length ? <Strip pictures={rest} blocked={blockedOn(page)} /> : null}
      </Card>
    </div>
  );
};
