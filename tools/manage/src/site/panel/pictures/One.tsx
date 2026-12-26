// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture: the whole picture with its 16:9 card crop marked, its stars, then its words, place,
 * time, What and Scene, Who, gear and where the page uses it, each editable. It opens by the
 * panel's width: a screen of its own with Previous and Next at the Panel width (and from Choose),
 * in place under its line in the table at Wide, and in a drawer beside the table at Full. Opened
 * from Choose it is a look only: the picture, its tick, stars, camera, day and where it lives.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import { MANAGE_API } from "../api.ts";
import { UsedIn } from "../life/parts.tsx";
import { Icon } from "../kit/icons.tsx";
import { PictureState as States } from "../kit/parts.tsx";
import type { Editors } from "./editors.tsx";
import { type OnEdit, Field, GearCell, PlaceCell, TagsBox, TimeCell, WordsBox } from "./Cells.tsx";
import { coversWith, nameOf, numberOf, thumbOf } from "./model.ts";
import { isCover, type Item, Marks, PictureTick, Stars } from "./parts.tsx";
import {
  cameraOf,
  gearOf,
  type Guess,
  type Guesses,
  keywordsOf,
  timeOf,
  wordsOf,
} from "./shape.ts";
import { KeywordChip } from "./Tags.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** How one picture opens. */
export type OneMode = "screen" | "inline" | "drawer";

/** One picture, as it opens. */
export const One = ({
  item,
  mode,
  look = false,
  editors,
  guesses,
  covers,
  onCover,
  onEdit,
  onTick,
  onAccept,
  onStep,
  ends,
  onClose,
  usedIn,
  page,
  wantsAlt,
  ticks,
}: {
  readonly item: Item;
  readonly mode: OneMode;
  /** Opened from Choose: the picture and what helps pick it, nothing to fill in. */
  readonly look?: boolean;
  /** The place picker and the time fields, for this picture's place and time. */
  readonly editors?: Editors;
  readonly guesses: Guesses;
  readonly covers: readonly number[];
  /** Sets the page's covers; none where the page keeps its cover elsewhere (a client gallery). */
  readonly onCover: ((covers: number[]) => void) | undefined;
  readonly onEdit: OnEdit;
  readonly onTick: (on: boolean) => void;
  readonly onAccept: (guess: Guess) => void;
  /** Steps to the picture before or after it in the view, when there is one. */
  readonly onStep: ((by: -1 | 1) => void) | undefined;
  /** Whether a picture comes before and after it in the view: a step with none is switched off. */
  readonly ends?: { readonly first: boolean; readonly last: boolean } | undefined;
  readonly onClose: () => void;
  /** Where the page shows it beside its covers: the section it lands in. */
  readonly usedIn?: string | undefined;
  /** The page the pictures are, for where the site uses each: none for a client gallery. */
  readonly page?: { readonly address: string; readonly stamp: string } | undefined;
  readonly wantsAlt: boolean;
  readonly ticks: boolean;
}) => {
  const p = item.picture;
  const name = nameOf(p);
  const g = guesses.get(p.id);
  const needs = item.state.needs;
  const n = numberOf(p);
  const cover = isCover(p, covers);
  const film = p.stack?.files.find((f) => f.kind === "video")?.file;
  const root = useRef<HTMLElement>(null);
  // Opened, the picture takes the focus at its name, and its arrows step through the view. On a
  // screen of its own it opens at the top, its Back and name in view, however far down it was;
  // under its row or beside the list it is brought into view.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>(".pw-one-name")?.focus({ preventScroll: true });
    if (mode === "screen") {
      const screen = root.current?.closest(".screen");
      if (screen) screen.scrollTop = 0;
    } else root.current?.scrollIntoView?.({ block: "nearest" });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- again for each picture
  }, [p.id, mode]);
  // Escape closes it; the arrows step through the view, unless a box is being typed in or a film
  // has the focus (its own controls seek with the arrows). Heard once, by the newest handlers.
  const heard = useRef({ onClose, onStep });
  useEffect(() => {
    heard.current = { onClose, onStep };
  });
  useEffect(() => {
    const at = root.current;
    /* v8 ignore next -- a guard: the screen is drawn before its effect runs */
    if (!at) return undefined;
    const key = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) {
        // Escape from a box steps out of the box, to the picture's name: the next one closes the
        // picture. Left to pass, it would close the whole screen behind it.
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          at.querySelector<HTMLElement>(".pw-one-name")?.focus({ preventScroll: true });
        }
        return;
      }
      const { onClose: close, onStep: step } = heard.current;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
      if (step && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !target.closest("video")) {
        e.preventDefault();
        step(e.key === "ArrowLeft" ? -1 : 1);
      }
    };
    at.addEventListener("keydown", key);
    return () => at.removeEventListener("keydown", key);
  }, []);
  const caption = p.facts.caption;
  // A caption of its own: an empty one is none, so no empty box opens beside the words.
  const own = Boolean(caption) && caption !== (p.facts.alt ?? "");
  // The frame takes the picture's own shape, so all of it shows whichever way it stands.
  const shape = p.width && p.height ? { aspectRatio: `${p.width} / ${p.height}` } : undefined;
  const [asked, setAsked] = useState(false);
  const separate = own || asked;
  const used = [...(cover ? [W.usedCover] : []), ...(usedIn ? [usedIn] : [])];
  return (
    <section ref={root} className={`pw-one ${mode}`} aria-label={name}>
      <header className="pw-one-head">
        <PictureTick item={item} ticks={ticks} onTick={onTick} />
        <h3 className="pw-one-name" tabIndex={-1}>
          {name}
        </h3>
        <States
          at={item.state.lives}
          sync={item.state.sync === "blocked" ? undefined : item.state.sync}
          word={false}
        />
        <span className="pw-bar-gap" />
        {onStep ? (
          <>
            <button
              type="button"
              className="pw-tool"
              aria-label={W.previous}
              title={`${W.previous} (←)`}
              disabled={ends?.first}
              onClick={() => onStep(-1)}
            >
              <Icon name="left" />
            </button>
            <button
              type="button"
              className="pw-tool"
              aria-label={W.next}
              title={`${W.next} (→)`}
              disabled={ends?.last}
              onClick={() => onStep(1)}
            >
              <Icon name="right" />
            </button>
          </>
        ) : null}
        {mode === "screen" ? null : (
          <button
            type="button"
            className="pw-tool"
            aria-label={W.closePicture(name)}
            title={`${W.close} (Esc)`}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </header>
      <p className="pw-one-marks">
        <Stars n={p.facts.rating} />
        <Marks state={item.state} choose={look} />
        {look ? (
          <>
            <span className="pw-bar-gap" />
            <small>{[cameraOf(p), timeOf(p)].filter(Boolean).join(" · ")}</small>
          </>
        ) : null}
      </p>
      {/* Said whole here only where the mark beside the stars says it short. */}
      {!look &&
      item.state.sync === "blocked" &&
      item.state.syncWhy &&
      item.state.syncWhy !== item.state.syncWord ? (
        <p className="pw-one-blocked">{item.state.syncWhy}</p>
      ) : null}
      <div className="pw-one-body">
        <figure
          className="pw-big"
          style={{
            ...shape,
            ...(p.cloud?.preview ? { backgroundImage: `url("${p.cloud.preview}")` } : {}),
          }}
        >
          {film ? (
            // A film plays from its own file; it is Mark's own footage, looked at before its words
            // are written, so it has no captions to give.
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- see above
            <video
              controls
              preload="metadata"
              aria-label={W.filmOf(name)}
              src={`${MANAGE_API}/film?${new URLSearchParams({ file: film })}`}
              poster={thumbOf(p)}
            />
          ) : thumbOf(p) ? (
            <img src={thumbOf(p)} alt="" decoding="async" />
          ) : null}
          {film ? null : <span className="pw-crop" title={W.crop} aria-hidden="true" />}
          {!look && onCover && n !== undefined ? (
            <button
              type="button"
              className="pw-cover"
              aria-pressed={cover}
              aria-label={cover ? W.unCover : covers.length ? W.coverAdd : W.setCover}
              title={cover ? W.unCover : covers.length ? W.coverAdd : W.setCover}
              onClick={() => onCover(coversWith(covers, n, cover ? "off" : "add"))}
            >
              <Icon name="star" />
            </button>
          ) : null}
        </figure>
        {look ? null : (
          <div className="pw-fields">
            {wantsAlt ? (
              <Field label={W.words} how={W.wordsHow} wide>
                <WordsBox
                  name={name}
                  value={wordsOf(p)}
                  needed={needs.includes("words")}
                  multiline
                  onSave={(v) =>
                    onEdit(
                      W.wordsSet(name),
                      v.trim() ? { set: { alt: v.trim() } } : { clear: ["alt"] },
                    )
                  }
                />
              </Field>
            ) : null}
            {wantsAlt && separate ? (
              <Field label={W.caption} how={W.separateHow} wide>
                <WordsBox
                  name={name}
                  label={W.captionSet(name)}
                  value={caption ?? ""}
                  needed={false}
                  multiline
                  onSave={(v) =>
                    onEdit(
                      W.captionSet(name),
                      v.trim() ? { set: { caption: v.trim() } } : { clear: ["caption"] },
                    )
                  }
                />
              </Field>
            ) : wantsAlt ? (
              <button
                type="button"
                className="pw-link pw-separate"
                title={W.separateHow}
                onClick={() => setAsked(true)}
              >
                {W.separateCaption}
              </button>
            ) : null}
            <Field label={W.place}>
              <PlaceCell
                picture={p}
                guess={g?.place}
                needed={needs.includes("place")}
                onAccept={onAccept}
                {...(editors ? { editor: (close: () => void) => editors.place(p.id, close) } : {})}
              />
            </Field>
            <Field label={W.time}>
              <TimeCell
                picture={p}
                guess={g?.time}
                needed={needs.includes("time") || needs.includes("zone")}
                onAccept={onAccept}
                {...(editors ? { editor: (close: () => void) => editors.time(p.id, close) } : {})}
              />
            </Field>
            <Field label={`${W.what} · ${W.scene}`}>
              <TagsBox picture={p} name={name} groups={["what", "scene"]} onEdit={onEdit} />
            </Field>
            <Field label={W.who}>
              <TagsBox picture={p} name={name} groups={["who"]} onEdit={onEdit} />
            </Field>
            {keywordsOf(p).length ? (
              <Field label={W.keywords}>
                <span className="pw-tags">
                  {keywordsOf(p).map((k) => (
                    <KeywordChip key={k} keyword={k} onEdit={onEdit} />
                  ))}
                </span>
              </Field>
            ) : null}
            {gearOf(p) ? (
              <Field label={W.gear} how={W.gearHow}>
                <GearCell picture={p} />
              </Field>
            ) : null}
            {page && n !== undefined ? null : used.length ? (
              <Field label={W.usedIn}>
                <span className="pw-used">{used.join(" · ")}</span>
              </Field>
            ) : null}
          </div>
        )}
        {/* Where the site shows it: the page's covers and cards, and every page's body. */}
        {!look && page && n !== undefined ? (
          <UsedIn address={page.address} stamp={page.stamp} n={n} />
        ) : null}
      </div>
    </section>
  );
};
