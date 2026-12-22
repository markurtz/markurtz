// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One picture at a time: the one the keyboard is on (else the first shown), large, with its files
 * as tabs (RAW, export, sidecar, the web copy) to compare what is here with what the site has, and
 * a strip of its neighbors below. Moving picks the picture moved to, so the right column always
 * shows its values; with several picked, it steps through those, which stay picked, and says so: the arrows move when no field has the cursor, and Page Up and Page Down move
 * even from a field, which keeps its place, so a caption or a tag can be typed picture after
 * picture. Space goes back to the gallery. A film plays from its local file, or its web copy.
 * An HDR photo's export shows in HDR, with a switch to see it in standard range.
 *
 * @module
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { cloudThumbUrl, filmUrl, type Picture, thumbUrl } from "../../api.ts";
import { useViewKeys } from "../../select/keys.ts";
import { SELECTION_WORDS } from "../../filters/states.ts";
import { marksOf } from "../../select/marks.ts";
import { CloudMark, NoPreview, SyncBadge } from "../../shared/marks.tsx";
import { Tile } from "../../shared/Tile.tsx";
import { useTip } from "../../shared/Tip.tsx";
import { nameOf, useFilterContext, useShown } from "../../store/media.ts";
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
  /** A camera's own film, which shows only once its maker's app exports it. */
  readonly source?: boolean;
  /** Where a film plays from; none for a film with no copy that plays (a client gallery's). */
  readonly play?: string | undefined;
  /** Where its HDR preview is: only an HDR photo's leader, the JPEG exported with HDR. */
  readonly hdr?: string | undefined;
}

/** The kind of a file, in a tab's words. */
const KIND_WORDS = {
  raw: "RAW",
  image: "Picture",
  video: "Film",
  pdf: "PDF",
  sidecar: "Sidecar",
  source: "360 film",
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
        src:
          f.kind === "sidecar" || f.kind === "source" || f.kind === "other"
            ? undefined
            : thumbUrl(f.file, "preview"),
        source: f.kind === "source",
        film: f.kind === "video",
        play: f.kind === "video" ? filmUrl(f.file) : undefined,
        hdr:
          f.file === p.stack?.id && p.stack.range === "hdr" ? thumbUrl(f.file, "hdr") : undefined,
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
            play: p.cloud.film,
          },
        ]
      : []),
  ];
};

/**
 * Moves to a picture and keeps a field's place: a field of the right column that had the cursor
 * has it again once the column shows the new picture. Stepping through several picked pictures
 * keeps them picked and only moves the keyboard's place; else the picture moved to is picked.
 */
const moveKeeping = (store: Store, id: string, many: boolean): void => {
  const active = document.activeElement;
  const name =
    active instanceof HTMLElement && active.closest(".right")
      ? active.getAttribute("aria-label")
      : null;
  if (name !== null) (active as HTMLElement).blur();
  if (many) store.focus(id);
  else store.pick(id);
  if (name !== null)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`.right [aria-label="${CSS.escape(name)}"]`)?.focus(),
    );
};

/** The sides of an HDR photo's preview switch, with their tips. */
const RANGE_SIDES = [
  { name: "HDR", help: "As HDR screens show it on the site" },
  { name: "SDR", help: "As every other screen shows it" },
] as const;

/** One side of the preview switch, with its tip. */
const RangeButton = (props: {
  readonly name: string;
  readonly help: string;
  readonly on: boolean;
  readonly onPick: () => void;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(props.help);
  return (
    <>
      <button type="button" aria-pressed={props.on} onClick={props.onPick} {...tip}>
        {props.name}
      </button>
      {shown}
    </>
  );
};

/** The picture large, in the tab picked. */
const Stage = ({ picture }: { readonly picture: Picture }) => {
  const faces = facesOf(picture);
  const [tab, setTab] = useState(faces[0]?.key);
  const face = faces.find((f) => f.key === tab) ?? faces[0];
  const [failed, setFailed] = useState<string>();
  const [sdr, setSdr] = useState(false);
  const src = face?.hdr && !sdr ? face.hdr : face?.src;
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
        ) : src && failed !== src ? (
          <img
            src={src}
            alt={picture.facts.alt ?? ""}
            className={src === face?.hdr ? "single-hdr" : undefined}
            onError={() => (src === face?.hdr ? setSdr(true) : setFailed(src))}
            style={
              picture.cloud?.preview
                ? { backgroundImage: `url("${picture.cloud.preview}")` }
                : undefined
            }
          />
        ) : face?.src ? (
          <NoPreview name={face.title} />
        ) : (
          <p className="single-none">
            {face?.source
              ? `${face.title} shows once its camera's app exports it.`
              : face
                ? `${face.title} has no picture to show.`
                : "This picture has no file to show."}
          </p>
        )}
        {face?.film && <span className="tile-film">Film</span>}
      </div>
      {face?.hdr && (
        <fieldset className="single-range" aria-label="Dynamic range">
          {RANGE_SIDES.map(({ name, help }) => (
            <RangeButton
              key={name}
              name={name}
              help={help}
              on={(name === "SDR") === sdr}
              onPick={() => setSdr(name === "SDR")}
            />
          ))}
        </fieldset>
      )}
    </div>
  );
};

export const SingleView = () => {
  const shown = useShown();
  const [focus, store] = useStore((s) => s.focus);
  const context = useFilterContext();
  const [selected] = useStore((s) => s.selected);
  const strip = useRef<HTMLDivElement>(null);
  // With several picked, Single steps through those (the right column edits them all); else
  // through everything shown, the picture on screen being the one picked.
  // Several picked stay picked even when the filter hides some of them.
  const picked = useMemo(() => shown.filter((q) => selected.has(q.id)), [shown, selected]);
  const many = selected.size > 1;
  const run = many && picked.length ? picked : shown;
  const at = Math.max(
    0,
    run.findIndex((q) => q.id === focus),
  );
  const p = run[at];
  useEffect(() => {
    if (!many && p && !(selected.size === 1 && selected.has(p.id))) store.pick(p.id);
  }, [many, p, selected, store]);
  // The strip keeps the picture shown in sight, each time it changes.
  const showing = p?.id;
  useEffect(() => {
    /* v8 ignore next -- the window shows its empty state, not an empty Single */
    if (showing === undefined) return;
    strip.current
      ?.querySelector("[data-focus]")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [showing]);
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
        const next = run[at + by];
        if (next) moveKeeping(store, next.id, many);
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
  /* v8 ignore next -- as above */
  if (!p) return null;
  const near = run.slice(Math.max(0, at - NEAR), at + NEAR + 1);
  const go = (by: number): void => moveKeeping(store, (run[at + by] as Picture).id, many);
  const marks = marksOf(p, context);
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
        <SyncBadge marks={marks} tip />
        {marks.location === "site" && <CloudMark />}
        <span className="single-name">{nameOf(p)}</span>
        {marks.selection && marks.selection !== "included" && (
          <span className="single-at">{SELECTION_WORDS[marks.selection].name}</span>
        )}
        <span className="single-at">
          {at + 1} of {run.length}
          {run === picked && " selected"}
        </span>
        {p.facts.taken && <span className="single-at">{p.facts.taken.replace("T", " ")}</span>}
        <button
          type="button"
          aria-label="The picture after"
          aria-keyshortcuts="ArrowRight PageDown"
          disabled={at === run.length - 1}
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
            selected={selected.has(q.id)}
            focused={q.id === p.id}
            size={64}
            marks={marksOf(q, context)}
            onPick={() => moveKeeping(store, q.id, many)}
          />
        ))}
      </div>
    </figure>
  );
};
