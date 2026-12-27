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

import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AlbumMedia, Picture } from "../../../app/albums/types.ts";
import type { PageView } from "../api.ts";
import { Card, Chip, Tip } from "../kit/parts.tsx";
import { hearNews } from "../news.ts";
import { type Held, loadHeld, media, thumbOf, useAlbumKept, withHeld } from "../pictures/model.ts";
import type { BodyPartProps, SectionMetaProps, SectionPartProps } from "../registry.ts";
import { focusBack, useFocusBack } from "./kept.ts";
import { savingBy } from "./PageRows.tsx";
import {
  albumOfPage,
  chipsOf,
  endOf,
  hasPictures,
  onPage,
  restHidden,
  sectionsOf,
  splitRows,
  tookOf,
} from "./sections.ts";
import { SECTIONS } from "./words.ts";

/**
 * The pictures last read for each album, with the version of its page they were read for: the
 * page's cards share the one read, and an older version's read is let go as the next is asked.
 */
const read = new Map<
  string,
  { readonly stamp: string; readonly asked: Promise<readonly Picture[]> }
>();

/** The pictures last laid over with held edits: for which pictures and which edits. */
let laidLast:
  | { pictures: readonly Picture[]; held: readonly Held[]; laid: readonly Picture[] }
  | undefined;

/**
 * Each picture's facts as its file says them, with every edit held now laid over as its view;
 * made once for the pictures and the edits as they are, so the page's cards share the one list.
 */
const laidOf = (pictures: readonly Picture[], held: readonly Held[]): readonly Picture[] => {
  if (laidLast?.pictures !== pictures || laidLast.held !== held)
    laidLast = {
      pictures,
      held,
      laid: pictures.map((p) => ({ ...p, view: withHeld(p, held).facts })),
    };
  return laidLast.laid;
};

/** Counts each time a read is forgotten, so every card that shows it reads again. */
let forgotten = 0;
const hearing = new Set<() => void>();
const hearForgotten = (heard: () => void): (() => void) => {
  hearing.add(heard);
  return () => hearing.delete(heard);
};

/**
 * Forgets the pictures read: an album's, once its ticks or files changed outside its page's file
 * (the page's version stays the same then), or every album's, for tests.
 */
export const forgetRead = (album?: string): void => {
  if (album === undefined) read.clear();
  else read.delete(album);
  forgotten += 1;
  for (const heard of hearing) heard();
};

/** How long news of the library's files settles before the pictures are read again (ms). */
const NEWS_SETTLE_MS = 400;

/** What a page's cards know of its pictures. */
export interface PageRead {
  /** Every ticked picture; undefined while they are read, and when they can't be. */
  readonly pictures: readonly Picture[] | undefined;
  /** Why they couldn't be read, until a read succeeds. */
  readonly error: string | undefined;
  /** Reads them again. */
  readonly again: () => void;
}

/** The reads to forget once the news settles, by album: one wait for every card and screen. */
const settling = new Map<string, ReturnType<typeof setTimeout>>();

/** Forgets an album's read a moment after the last news of it, so a run of news reads it once. */
const forgetSoon = (album: string): void => {
  clearTimeout(settling.get(album));
  settling.set(
    album,
    setTimeout(() => {
      settling.delete(album);
      forgetRead(album);
    }, NEWS_SETTLE_MS),
  );
};

/**
 * The pictures that go on the page (every ticked one), read once for each version of the page,
 * whichever card asks first, and again as the library's files change. A page whose kind holds no
 * pictures asks for none.
 */
export const usePageRead = (page: PageView): PageRead => {
  const wanted = hasPictures(page);
  const album = albumOfPage(page);
  const stamp = page.stamp;
  const [got, setGot] = useState<{ album: string; pictures: readonly Picture[] }>();
  const [failed, setFailed] = useState<{ album: string; message: string; turn: number }>();
  const turn = useSyncExternalStore(hearForgotten, () => forgotten);
  // The edits held on this machine count before they are saved: a section by day, place or tag
  // takes a picture as it will be.
  const held = useAlbumKept(album).held;
  useEffect(() => {
    if (wanted) void loadHeld(album);
  }, [album, wanted]);
  // A file added, changed or gone (or a folder gone or back) changes the pictures while the
  // page's own version stays the same.
  useEffect(() => {
    if (!wanted) return undefined;
    const soon = (): void => forgetSoon(album);
    const stops = [hearNews("changed", soon), hearNews("library", soon)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [album, wanted]);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    const cached = read.get(album);
    const asked =
      cached?.stamp === stamp
        ? cached.asked
        : media<AlbumMedia>(
            `/albums/media?${new URLSearchParams({ id: album })}`,
            undefined,
            "GET",
          ).then((m) => m.pictures.filter(onPage));
    read.set(album, { stamp, asked });
    asked
      .then((pictures) => {
        if (!live) return;
        setGot({ album, pictures });
        setFailed(undefined);
        return undefined;
      })
      .catch((e: unknown) => {
        // A failed read is asked again by the next card, or by Try again.
        if (read.get(album)?.asked === asked) read.delete(album);
        if (live) setFailed({ album, message: e instanceof Error ? e.message : String(e), turn });
      });
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- asked again with each turn
  }, [album, stamp, wanted, turn]);
  // While a new version of the page is read, the album's last pictures stand: nothing open on
  // them (a picture, a list) closes and opens again with each write.
  const pictures = wanted && got?.album === album ? got.pictures : undefined;
  return {
    pictures: pictures && laidOf(pictures, held),
    // A failure is this read's: while it is tried again, the screen says it is reading.
    error: wanted && failed?.album === album && failed.turn === turn ? failed.message : undefined,
    again: () => forgetRead(album),
  };
};

/** The page's pictures alone: see {@link usePageRead}. */
export const usePagePictures = (page: PageView): readonly Picture[] | undefined =>
  usePageRead(page).pictures;

/** Says the pictures are being read, or why they couldn't be, with a button to try again. */
export const Reading = ({ read: r, words }: { readonly read: PageRead; readonly words: string }) =>
  r.error === undefined ? (
    <p className="quiet">{words}</p>
  ) : (
    <p className="quiet" role="alert">
      {SECTIONS.unread(r.error)}{" "}
      <button type="button" className="pill" onClick={r.again}>
        {SECTIONS.tryAgain}
      </button>
    </p>
  );

/** What each section takes, worked out last: for which page and which pictures. */
let taken:
  | { page: PageView; pictures: readonly Picture[]; took: ReturnType<typeof tookOf> }
  | undefined;

/**
 * What each section of a page takes of its pictures, worked out once for the page and the
 * pictures as they are: every card of the first screen asks, and all share the one answer.
 */
export const takenOf = (
  page: PageView,
  pictures: readonly Picture[],
): ReturnType<typeof tookOf> => {
  if (taken?.page !== page || taken.pictures !== pictures)
    taken = { page, pictures, took: tookOf(page, pictures) };
  return taken.took;
};

/** Whether a picture on the page still lacks something before it can go up. */
export const isBlocked = (p: Picture): boolean => p.standing.state === "blocked";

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
  const took = pictures ? takenOf(page, pictures).sections.get(n) : undefined;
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
      {took?.pictures.length ? <Strip pictures={took.pictures} blocked={isBlocked} /> : null}
    </div>
  );
};

/**
 * A section card's count: how many pictures it takes, once they are read and it takes any; else
 * its rows.
 */
export const SectionMeta = ({ page, n, fallback }: SectionMetaProps) => {
  const pictures = usePagePictures(page);
  const took = hasPictures(page) && pictures ? takenOf(page, pictures).sections.get(n) : undefined;
  if (!took?.pictures.length) return <>{fallback}</>;
  return <Counts pictures={took.pictures} blocked={isBlocked} earlier={took.earlier} />;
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
export const RestCard = ({ page, save, saveBy, go }: BodyPartProps) => {
  const pictures = usePagePictures(page);
  const saveNow = savingBy(page, save, saveBy);
  // Hide and Show hand the focus back to its menu, across the reload the write brings.
  const toMenu = `${page.address}:rest`;
  const box = useFocusBack<HTMLDivElement>(toMenu, MENU);
  if (!hasPictures(page)) return null;
  const hidden = restHidden(page);
  const rest = pictures ? takenOf(page, pictures).rest : undefined;
  const byDay = rest ? splitRows(rest, "day") : [];
  const byPlace = rest ? splitRows(rest, "place") : [];
  // A split adds one titled section a day (or place) after the last row as the writes before left
  // the page, and opens the first.
  const split = (rows: readonly unknown[]): void =>
    saveNow((now) => {
      const at = endOf(now);
      go({ name: "row", row: `body.${at}` });
      return [{ path: ["body", at], insert: rows }];
    });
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
              <Counts pictures={rest} blocked={isBlocked} />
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
        {rest?.length ? <Strip pictures={rest} blocked={isBlocked} /> : null}
      </Card>
    </div>
  );
};
