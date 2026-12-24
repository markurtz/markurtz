// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture: the picture with its 16:9 card crop marked, then its words, place, time, What and
 * Scene, Who, gear and where the page uses it. It opens by the panel's width: a screen of its own
 * with Previous and Next at the Panel width (and from the Grid at Wide), in place under its line in
 * the List at Wide, and in a drawer beside the views at Full.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import { MEDIA_API } from "../api.ts";
import { UsedIn } from "../life/parts.tsx";
import { Icon } from "../kit/icons.tsx";
import { PictureState as States } from "../kit/parts.tsx";
import { type OnEdit, Field, GearCell, PlaceCell, TagsBox, TimeCell, WordsBox } from "./Cells.tsx";
import { coversWith, nameOf, numberOf, thumbOf } from "./model.ts";
import { isCover, type Item, PictureTick } from "./parts.tsx";
import type { Guess, Guesses } from "./shape.ts";
import { wordsOf } from "./shape.ts";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** How one picture opens. */
export type OneMode = "screen" | "inline" | "drawer";

/** One picture, as it opens. */
export const One = ({
  item,
  mode,
  guesses,
  covers,
  onCover,
  onEdit,
  onTick,
  onAccept,
  onStep,
  onClose,
  usedIn,
  page,
  wantsAlt,
  ticks,
}: {
  readonly item: Item;
  readonly mode: OneMode;
  readonly guesses: Guesses;
  readonly covers: readonly number[];
  /** Sets the page's covers; none where the page keeps its cover elsewhere (a client gallery). */
  readonly onCover: ((covers: number[]) => void) | undefined;
  readonly onEdit: OnEdit;
  readonly onTick: (on: boolean) => void;
  readonly onAccept: (guess: Guess) => void;
  /** Steps to the picture before or after it in the view, when there is one. */
  readonly onStep: ((by: -1 | 1) => void) | undefined;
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
  // Opened, the picture takes the focus at its name, and its arrows step through the view.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>(".pw-one-name")?.focus({ preventScroll: true });
    if (mode !== "inline") root.current?.scrollIntoView?.({ block: "nearest" });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- again for each picture
  }, [p.id, mode]);
  // Escape closes it; the arrows step through the view, unless a box is being typed in.
  useEffect(() => {
    const at = root.current;
    /* v8 ignore next -- a guard: the screen is drawn before its effect runs */
    if (!at) return undefined;
    const key = (e: KeyboardEvent): void => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select");
      if (typing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      if (onStep && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        onStep(e.key === "ArrowLeft" ? -1 : 1);
      }
    };
    at.addEventListener("keydown", key);
    return () => at.removeEventListener("keydown", key);
  });
  const caption = p.facts.caption;
  const own = caption !== undefined && caption !== (p.facts.alt ?? "");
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
          sync={item.state.sync}
          why={item.state.syncWhy}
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
              onClick={() => onStep(-1)}
            >
              <Icon name="left" />
            </button>
            <button
              type="button"
              className="pw-tool"
              aria-label={W.next}
              title={`${W.next} (→)`}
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
            aria-label={W.close}
            title={`${W.close} (Esc)`}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </header>
      {item.state.sync === "blocked" && item.state.syncWhy ? (
        <p className="pw-one-blocked">{item.state.syncWhy}</p>
      ) : null}
      <div className="pw-one-body">
        <figure
          className="pw-big"
          style={p.cloud?.preview ? { backgroundImage: `url("${p.cloud.preview}")` } : undefined}
        >
          {film ? (
            // A film plays from its own file; it is Mark's own footage, looked at before its words
            // are written, so it has no captions to give.
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- see above
            <video
              controls
              preload="metadata"
              aria-label={W.filmOf(name)}
              src={`${MEDIA_API}/film?${new URLSearchParams({ file: film })}`}
              poster={thumbOf(p)}
            />
          ) : thumbOf(p) ? (
            <img src={thumbOf(p)} alt="" decoding="async" />
          ) : null}
          <span className="pw-crop" title={W.crop}>
            <span className="vh">{W.crop}</span>
          </span>
          {onCover && n !== undefined ? (
            <button
              type="button"
              className="pw-cover"
              aria-label={cover ? W.unCover : covers.length ? W.coverAdd : W.setCover}
              title={cover ? W.unCover : covers.length ? W.coverAdd : W.setCover}
              onClick={() => onCover(coversWith(covers, n, cover ? "off" : "add"))}
            >
              <Icon name="star" />
            </button>
          ) : null}
        </figure>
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
            />
          </Field>
          <Field label={W.time}>
            <TimeCell
              picture={p}
              guess={g?.time}
              needed={needs.includes("time") || needs.includes("zone")}
              onAccept={onAccept}
            />
          </Field>
          <Field label={`${W.what} · ${W.scene}`}>
            <TagsBox
              picture={p}
              name={name}
              groups={["what", "scene"]}
              addTo="what"
              onEdit={onEdit}
            />
          </Field>
          <Field label={W.who}>
            <TagsBox picture={p} name={name} groups={["who"]} addTo="who" onEdit={onEdit} />
          </Field>
          <Field label={W.gear} how={W.gearHow}>
            <GearCell picture={p} />
          </Field>
          {page && n !== undefined ? null : used.length ? (
            <Field label={W.usedIn}>
              <span className="pw-used">{used.join(" · ")}</span>
            </Field>
          ) : null}
        </div>
        {/* Where the site shows it: the page's covers and cards, and every page's body. */}
        {page && n !== undefined ? (
          <UsedIn address={page.address} stamp={page.stamp} n={n} />
        ) : null}
      </div>
    </section>
  );
};
