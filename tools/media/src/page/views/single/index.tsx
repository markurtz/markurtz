// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture at a time: the one the keyboard is on (else the first shown), large, with its files
 * as tabs (RAW, export, sidecar, the web copy) to compare what is here with what the site has, and
 * a strip of its neighbors below. Moving picks the picture moved to, so the right column always
 * shows its values: the arrows move when no field has the cursor, and Page Up and Page Down move
 * even from a field, which keeps its place, so a caption or a tag can be typed picture after
 * picture. Space goes back to the gallery. A film plays from its local file.
 *
 * @module
 */

import { useEffect, useRef, useState } from "react";
import { cloudThumbUrl, filmUrl, type Picture, thumbUrl } from "../../api.ts";
import { useViewKeys } from "../../select/keys.ts";
import { touchedOf, warningOf } from "../../select/marks.ts";
import { SyncMark, WhereMark } from "../../shared/marks.tsx";
import { Tile } from "../../shared/Tile.tsx";
import { nameOf, useShown } from "../../store/media.ts";
import { type Store, useStore } from "../../store/store.ts";
import "./single.css";

/** How many neighbors the strip shows on each side. */
const NEAR = 12;

/** One of a picture's files, or its web copy, as a tab. */
interface Face {
  readonly key: string;
  /** The tab's words, such as "RAW .CR3" or "Web copy". */
  readonly name: string;
  /** Its full name, on hover. */
  readonly title: string;
  /** Where its picture is; none for a file with no picture (a sidecar). */
  readonly src?: string | undefined;
  readonly film?: boolean;
  /** Where a film plays from; none for a film with no copy that plays yet (the web copy's). */
  readonly play?: string | undefined;
}

/** The kind of a file, in a tab's words. */
const KIND_WORDS = {
  raw: "RAW",
  image: "Picture",
  video: "Film",
  pdf: "PDF",
  sidecar: "Sidecar",
  other: "File",
} as const;

/** A picture's tabs: each local file in its stack's order, then the web copy. */
export const facesOf = (p: Picture): Face[] => {
  const files = p.stack?.files ?? [];
  const raw = files.some((f) => f.kind === "raw");
  return [
    ...files.map((f) => {
      const dot = f.name.lastIndexOf(".");
      const kind = f.kind === "image" && raw ? "Export" : KIND_WORDS[f.kind];
      return {
        key: f.file,
        name: dot === -1 ? kind : `${kind} ${f.name.slice(dot)}`,
        title: f.name,
        src: f.kind === "sidecar" || f.kind === "other" ? undefined : thumbUrl(f.file, "preview"),
        film: f.kind === "video",
        play: f.kind === "video" ? filmUrl(f.file) : undefined,
      };
    }),
    ...(p.cloud && p.cloud.kind !== "file"
      ? [
          {
            key: "cloud",
            name: "Web copy",
            title: p.cloud.name,
            src: cloudThumbUrl(p.cloud.ref),
            film: p.cloud.kind === "video",
          },
        ]
      : []),
  ];
};

/**
 * Moves to a picture and keeps a field's place: the field the cursor was in (in the right column)
 * has it again once the column shows the new picture.
 */
const moveKeeping = (store: Store, id: string): void => {
  const active = document.activeElement;
  const name = active instanceof HTMLElement ? active.getAttribute("aria-label") : null;
  if (name !== null) (active as HTMLElement).blur();
  store.pick(id);
  if (name !== null)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`.right [aria-label="${CSS.escape(name)}"]`)?.focus(),
    );
};

/** The picture large, in the tab picked. */
const Stage = ({ picture }: { readonly picture: Picture }) => {
  const faces = facesOf(picture);
  const [tab, setTab] = useState(faces[0]?.key);
  const face = faces.find((f) => f.key === tab) ?? faces[0];
  return (
    <div className="single-stage">
      {faces.length > 1 && (
        <div className="single-tabs" role="tablist" aria-label="Files">
          {faces.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              title={f.title}
              aria-selected={f === face}
              onClick={() => setTab(f.key)}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}
      <div className="single-picture" role="tabpanel">
        {face?.play ? (
          <video src={face.play} poster={face.src} controls preload="metadata">
            <track kind="captions" />
          </video>
        ) : face?.src ? (
          <img
            src={face.src}
            alt={picture.facts.alt ?? ""}
            style={
              picture.cloud?.preview
                ? { backgroundImage: `url("${picture.cloud.preview}")` }
                : undefined
            }
          />
        ) : (
          <p className="single-none">
            {face ? `${face.title} has no picture to show.` : "This picture has no file to show."}
          </p>
        )}
        {face?.film && <span className="tile-film">Film</span>}
      </div>
    </div>
  );
};

export const SingleView = () => {
  const shown = useShown();
  const [focus, store] = useStore((s) => s.focus);
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const strip = useRef<HTMLDivElement>(null);
  const found = shown.findIndex((p) => p.id === focus);
  const at = Math.max(0, found);
  const p = shown[at];
  useEffect(() => {
    strip.current
      ?.querySelector("[data-focus]")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [p]);
  useViewKeys(
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !p) return false;
      const by =
        e.key === "ArrowLeft" || e.key === "PageUp"
          ? -1
          : e.key === "ArrowRight" || e.key === "PageDown"
            ? 1
            : 0;
      if (by) {
        const next = shown[at + by];
        if (next) moveKeeping(store, next.id);
        return true;
      }
      if (e.key === " ") {
        store.setView("gallery");
        return true;
      }
      return false;
    },
    ["PageUp", "PageDown"],
  );
  if (!p) return null;
  const near = shown.slice(Math.max(0, at - NEAR), at + NEAR + 1);
  const touched = touchedOf(changes, near);
  const go = (by: number): void => moveKeeping(store, (shown[at + by] as Picture).id);
  return (
    <figure className="single">
      <Stage key={p.id} picture={p} />
      <figcaption>
        <button
          type="button"
          aria-label="The picture before"
          aria-keyshortcuts="ArrowLeft PageUp"
          disabled={at === 0}
          onClick={() => go(-1)}
        >
          ←
        </button>
        <WhereMark where={p.where} />
        <span className="single-name">{nameOf(p)}</span>
        <span className="single-at">
          {at + 1} of {shown.length}
        </span>
        {p.facts.taken && <span className="single-at">{p.facts.taken.replace("T", " ")}</span>}
        {p.mark && <SyncMark mark={p.mark} />}
        <button
          type="button"
          aria-label="The picture after"
          aria-keyshortcuts="ArrowRight PageDown"
          disabled={at === shown.length - 1}
          onClick={() => go(1)}
        >
          →
        </button>
      </figcaption>
      <div ref={strip} className="single-strip" aria-label="Neighbors">
        {near.map((q) => (
          <Tile
            key={q.id}
            picture={q}
            selected={q.id === p.id}
            focused={q.id === p.id}
            size={64}
            suggestion={touched.get(q.id)?.suggestion === true}
            changed={touched.get(q.id)?.changed === true}
            warning={warningOf(q, album)}
            onPick={() => moveKeeping(store, q.id)}
          />
        ))}
      </div>
    </figure>
  );
};
