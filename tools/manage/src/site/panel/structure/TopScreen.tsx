// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Top's Layout and cover, on a page with pictures: how the page opens, picked from four small
 * pictures of it (the cover behind the title, beside it, a film, or no cover), and its covers as
 * thumbnails. The first cover is also the page's card and its link preview; Make first puts
 * another in its place, so covers are never dragged. Choose covers ticks pictures of the page in
 * or out. Each change is written into page.yaml at once.
 *
 * @module
 */

import { LAYOUTS, type Layout } from "@markurtz/content/schema";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Add, Group, Tip } from "../kit/parts.tsx";
import { nameOf, thumbOf } from "../pictures/model.ts";
import type { EditorProps } from "../registry.ts";
import { kindOfPage, savingBy } from "./PageRows.tsx";
import { type PageRead, Reading, usePageRead } from "./SectionCards.tsx";
import { focusBack, useFocusBack, useKept } from "./kept.ts";
import { pickOf, picksUnsent, refOf } from "./sections.ts";
import { Unsent } from "./Unsent.tsx";
import { LAYOUT_WORDS } from "../words.ts";
import { TOP as W } from "./words.ts";

/** The picker's order: Behind, Beside, Film, Plain. */
const ORDER: readonly Layout[] = ["behind", "side", "film", "plain"];

/** A small picture of a page opening each way: a cover, the title's lines, a film's play mark. */
const LayoutPicture = ({ layout }: { readonly layout: Layout }) => (
  <svg viewBox="0 0 48 32" className="k-lay-pic" aria-hidden="true">
    <rect x="0.5" y="0.5" width="47" height="31" rx="3" className="k-lay-frame" />
    {layout === "behind" ? (
      <>
        <rect x="3" y="3" width="42" height="26" rx="2" className="k-lay-img" />
        <rect x="7" y="19" width="20" height="3" rx="1.5" className="k-lay-on" />
        <rect x="7" y="24" width="13" height="2" rx="1" className="k-lay-on" />
      </>
    ) : null}
    {layout === "side" ? (
      <>
        <rect x="26" y="3" width="19" height="26" rx="2" className="k-lay-img" />
        <rect x="4" y="10" width="18" height="3" rx="1.5" className="k-lay-ink" />
        <rect x="4" y="16" width="13" height="2" rx="1" className="k-lay-ink" />
      </>
    ) : null}
    {layout === "film" ? (
      <>
        <rect x="3" y="3" width="42" height="26" rx="2" className="k-lay-img" />
        <path d="M21 11.5v9l8-4.5z" className="k-lay-on" />
      </>
    ) : null}
    {layout === "plain" ? (
      <>
        <rect x="6" y="10" width="26" height="3" rx="1.5" className="k-lay-ink" />
        <rect x="6" y="16" width="18" height="2" rx="1" className="k-lay-ink" />
        <rect x="6" y="21" width="22" height="2" rx="1" className="k-lay-faint" />
      </>
    ) : null}
  </svg>
);

/** The layout a page has: as written, else its kind's. */
export const layoutOf = (doc: Readonly<Record<string, unknown>>, fallback?: string): Layout => {
  const written = doc["top"];
  const found = LAYOUTS.find((l) => l === written) ?? LAYOUTS.find((l) => l === fallback);
  return found ?? "behind";
};

/** A page's covers as written: numbers, or a client gallery's photo ids. */
export const coversOf = (doc: Readonly<Record<string, unknown>>): (number | string)[] =>
  Array.isArray(doc["covers"])
    ? doc["covers"].filter(
        (c): c is number | string => typeof c === "number" || typeof c === "string",
      )
    : [];

/**
 * A page's covers once the pictures workspace, which knows covers by number, changed them: its
 * numbers in its order, with each cover it doesn't know (one not sent yet, by its fingerprint)
 * put back at the place it had.
 */
export const coversKept = (
  all: readonly (number | string)[],
  numbers: readonly number[],
): (number | string)[] => {
  const next: (number | string)[] = [...numbers];
  for (const [i, c] of all.entries())
    if (typeof c !== "number") next.splice(Math.min(i, next.length), 0, c);
  return next;
};

/** Top's Layout and cover screen. */
export const TopScreen = ({ page, save, saveBy }: EditorProps) => {
  const reading = usePageRead(page);
  const pictures = reading.pictures;
  const [choosing, setChoosing] = useKept(`${page.address}#top:choosing`, false);
  const dock = useDock();
  // Make the card and Take off hand the focus to Choose covers, across the reload too.
  const toChoose = `${page.address}#top:choose`;
  const chooseBox = useFocusBack<HTMLSpanElement>(toChoose);
  const layout = layoutOf(page.doc, kindOfPage(page)?.top);
  const covers = coversOf(page.doc);
  // An album's or a project's cover may be a picture not sent yet, named by its fingerprint.
  const unsent = picksUnsent(page);
  const byRef = new Map((pictures ?? []).map((p) => [pickOf(p, unsent), p]));
  // Each change is made from the covers as the writes before it left them: two quick picks made
  // before the panel draws again both land.
  const saveNow = savingBy(page, save, saveBy);
  const changeCovers = (
    change: (covers: readonly (number | string)[]) => readonly (number | string)[],
  ): void =>
    saveNow((now) => {
      const was = coversOf(now.doc);
      const next = change(was);
      return next.length === was.length && next.every((c, i) => c === was[i])
        ? undefined
        : [{ path: ["covers"], value: next.length ? next : undefined }];
    });
  const named = (c: number | string): string => {
    const p = byRef.get(c);
    return p ? nameOf(p) : String(c);
  };
  return (
    <div className="k-top-screen" data-dock={dock}>
      <Group label={W.layout} action={<Tip text={W.layoutTip} />}>
        <div className="k-lays" role="radiogroup" aria-label={W.layout}>
          {ORDER.map((l) => (
            <label key={l} className={l === layout ? "k-lay on" : "k-lay"}>
              <input
                type="radio"
                name="top-layout"
                checked={l === layout}
                onChange={() => save([{ path: ["top"], value: l }])}
              />
              <LayoutPicture layout={l} />
              <span>{LAYOUT_WORDS[l]}</span>
            </label>
          ))}
        </div>
      </Group>
      <Group
        label={W.covers}
        action={
          <span ref={chooseBox}>
            <Add
              label={choosing ? W.done : W.choose}
              icon={choosing ? "check" : "plus"}
              onClick={() => setChoosing(!choosing)}
            />
          </span>
        }
      >
        {covers.length ? (
          <ul className="k-covers" aria-label={W.covers}>
            {covers.map((c, i) => {
              const p = byRef.get(c);
              const src = p && thumbOf(p);
              return (
                <li key={String(c)} className="k-cover">
                  {src ? <img src={src} alt="" /> : <span className="k-strip-none" />}
                  <span className="k-cover-name">
                    {named(c)}
                    {p && refOf(p) === undefined ? <Unsent words={W.unsent} /> : null}
                  </span>
                  {i === 0 ? (
                    <span className="k-cover-first">
                      {W.first}
                      <Tip text={W.firstTip} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="k-icon-button"
                      aria-label={W.makeFirst(named(c))}
                      title={W.makeFirstTip}
                      onClick={() => {
                        focusBack(toChoose, chooseBox.current);
                        changeCovers((was) => [c, ...was.filter((x) => x !== c)]);
                      }}
                    >
                      <Icon name="star" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="k-icon-button"
                    aria-label={W.takeOff(named(c))}
                    title={W.takeOffTip}
                    onClick={() => {
                      focusBack(toChoose, chooseBox.current);
                      changeCovers((was) => was.filter((x) => x !== c));
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="quiet">{W.noCovers}</p>
        )}
        {choosing ? (
          <Choose
            reading={reading}
            covers={covers}
            unsent={unsent}
            onTick={(ref, on) =>
              changeCovers((was) =>
                on ? (was.includes(ref) ? was : [...was, ref]) : was.filter((x) => x !== ref),
              )
            }
          />
        ) : null}
      </Group>
    </div>
  );
};

/** The page's pictures as tiles to tick in or out as covers; one not on the site yet can't be. */
const Choose = ({
  reading,
  covers,
  unsent,
  onTick,
}: {
  /** The page's pictures, being read, read, or not readable. */
  readonly reading: PageRead;
  readonly covers: readonly (number | string)[];
  /** Whether a picture not sent yet can be a cover, by its fingerprint. */
  readonly unsent: boolean;
  readonly onTick: (ref: number | string, on: boolean) => void;
}) => {
  const pictures = reading.pictures;
  if (!pictures) return <Reading read={reading} words={W.reading} />;
  if (pictures.length === 0) return <p className="quiet">{W.noneTicked}</p>;
  return (
    <ul className="k-choose" aria-label={W.choose}>
      {pictures.map((p) => {
        const ref = pickOf(p, unsent);
        const src = thumbOf(p);
        const name = nameOf(p);
        const on = ref !== undefined && covers.includes(ref);
        const waits = refOf(p) === undefined;
        return (
          <li key={p.id}>
            <label
              className={["k-choose-tile", on && "on", ref === undefined && "off"]
                .filter(Boolean)
                .join(" ")}
              title={ref === undefined ? W.notOnSite : name}
              {...(waits && ref !== undefined && { "data-unsent": "" })}
            >
              <input
                type="checkbox"
                aria-label={W.coverOne(name)}
                checked={on}
                disabled={ref === undefined}
                onChange={(e) => ref !== undefined && onTick(ref, e.target.checked)}
              />
              {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span />}
              {waits && ref !== undefined ? <Unsent words={W.unsent} plain /> : null}
            </label>
          </li>
        );
      })}
    </ul>
  );
};
