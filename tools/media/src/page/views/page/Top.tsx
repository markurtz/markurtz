// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's top as the site opens it: its layout (the cover behind the title, a film, the cover
 * beside it, or no cover), its covers (more than one cross-fade as a slideshow; the first is also
 * the card's picture and the link preview), its title and summary, and the intro under it. Each
 * changes here: the layout from its four, covers from the pictures selected, put in order or taken
 * out, and the intro in its editor.
 *
 * @module
 */

import type { ItemRef, Layout } from "@markurtz/page-format/schema";
import { useEffect, useState } from "react";
import type { Picture } from "../../api.ts";
import { Thumb } from "../../shared/Tile.tsx";
import { IconButton } from "../../shared/Tip.tsx";
import { usePicked } from "../../store/media.ts";
import { Segmented } from "./Bar.tsx";
import { usePageView } from "./context.ts";
import { DEFAULT_LAYOUT, onSite, refWords } from "./model.ts";

/** The four layouts, in words. */
const LAYOUT_NAMES: readonly (readonly [Layout, string])[] = [
  ["behind", "Behind"],
  ["film", "Film"],
  ["side", "Side"],
  ["plain", "Plain"],
];

/** How long each cover of a slideshow shows, in milliseconds. */
const SLIDE_MS = 4000;

/** The covers, cross-fading one to the next as the site's slideshow does. */
const Slideshow = (props: { readonly pictures: readonly Picture[] }) => {
  const [at, setAt] = useState(0);
  const n = props.pictures.length;
  useEffect(() => {
    if (n < 2 || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setAt((i) => (i + 1) % n), SLIDE_MS);
    return () => clearInterval(timer);
  }, [n]);
  return (
    <div className="page-cover">
      {props.pictures.map((p, i) => (
        <div key={p.id} className="page-slide" data-on={i === at % n || undefined}>
          <Thumb picture={p} size="preview" />
        </div>
      ))}
    </div>
  );
};

/** The covers in order, each to move or take out. */
const CoverStrip = (props: { readonly covers: readonly ItemRef[] }) => {
  const { doc, page } = usePageView();
  const set = (covers: readonly ItemRef[], title: string): void => {
    doc.edit({ op: "top", title, covers: covers.length ? covers : null });
  };
  const names = (refs: readonly ItemRef[]): string =>
    refs.map((r) => refWords(r, page.pictures)).join(", ");
  return (
    <ol className="page-covers" aria-label="Covers">
      {props.covers.map((ref, i) => {
        const p = page.pictures.get(ref);
        const name = refWords(ref, page.pictures);
        const swap = (to: number): ItemRef[] => {
          const list = [...props.covers];
          [list[i], list[to]] = [list[to] as ItemRef, ref];
          return list;
        };
        return (
          <li key={String(ref)} className="page-cover-item">
            {p ? <Thumb picture={p} small /> : <span className="page-cover-gone">Gone</span>}
            <span className="page-cover-name">
              <span className="truncate">{name}</span>
              {i === 0 && <small className="muted truncate">Card and link preview</small>}
            </span>
            {doc.editable && (
              <span className="page-cover-tools">
                <IconButton
                  label={`Move ${name} earlier`}
                  disabled={i === 0}
                  onClick={() => set(swap(i - 1), `Covers: ${names(swap(i - 1))}`)}
                >
                  ←
                </IconButton>
                <IconButton
                  label={`Move ${name} later`}
                  disabled={i === props.covers.length - 1}
                  onClick={() => set(swap(i + 1), `Covers: ${names(swap(i + 1))}`)}
                >
                  →
                </IconButton>
                <IconButton
                  label={`Take ${name} out of the covers`}
                  onClick={() => {
                    const rest = props.covers.filter((c) => c !== ref);
                    set(rest, rest.length ? `Covers: ${names(rest)}` : "No covers");
                  }}
                >
                  ×
                </IconButton>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};

/** The page's top, its covers and its intro. */
export const Top = () => {
  const { doc, page, kind, open } = usePageView();
  const picked = usePicked();
  const { layout } = doc.now;
  const head = doc.state?.page.head ?? {};
  const shown = layout.top?.layout ?? DEFAULT_LAYOUT[kind];
  const covers = layout.top?.covers ?? [];
  const coverPictures = covers.flatMap((ref) => {
    const p = page.pictures.get(ref);
    return p ? [p] : [];
  });
  // The pictures selected that the site has, by their numbers: the ones a cover can be.
  const chosen = [...page.pictures].flatMap(([ref, p]) =>
    onSite(ref) && picked.includes(p) ? [ref] : [],
  );
  const fresh = chosen.filter((r) => !covers.includes(r));
  const names = (refs: readonly ItemRef[]): string =>
    refs.map((r) => refWords(r, page.pictures)).join(", ");
  const withCover = shown !== "plain" && coverPictures.length > 0;
  return (
    <section className="page-top" aria-label="Top">
      <div className="page-top-tools">
        <Segmented
          label="Top layout"
          small
          value={shown}
          options={LAYOUT_NAMES.map(([v, w]) => [
            v,
            v === DEFAULT_LAYOUT[kind] ? `${w} (default)` : w,
          ])}
          onPick={(v) =>
            doc.editable &&
            doc.edit({
              op: "top",
              title: `Top: ${LAYOUT_NAMES.find(([l]) => l === v)?.[1] ?? v}`,
              layout: v === DEFAULT_LAYOUT[kind] ? null : v,
            })
          }
        />
        {doc.editable && (
          <>
            <button
              type="button"
              className="btn btn--sm"
              disabled={chosen.length !== 1 || covers[0] === chosen[0]}
              title="Select one picture on the site"
              onClick={() => {
                const next = [
                  chosen[0] as ItemRef,
                  ...covers.slice(1).filter((c) => c !== chosen[0]),
                ];
                doc.edit({ op: "top", title: `Cover: ${names(next.slice(0, 1))}`, covers: next });
              }}
            >
              Make cover
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={!fresh.length}
              onClick={() => {
                const next = [...covers, ...fresh];
                doc.edit({ op: "top", title: `Covers: ${names(next)}`, covers: next });
              }}
            >
              {covers.length ? "Add to slideshow" : "Make covers"}
            </button>
          </>
        )}
      </div>
      <div className="page-hero" data-layout={shown} data-cover={withCover || undefined}>
        {withCover && <Slideshow pictures={coverPictures} />}
        {shown === "film" && withCover && <span className="page-play" aria-hidden="true" />}
        <div className="page-head">
          <h1>{head.title ?? "Untitled"}</h1>
          {head.summary && <p>{head.summary}</p>}
          {coverPictures.length > 1 && (
            <small className="page-slide-count">Slideshow of {coverPictures.length}</small>
          )}
        </div>
      </div>
      {covers.length > 0 && <CoverStrip covers={covers} />}
      <div className="page-intro" data-empty={!layout.intro || undefined}>
        {layout.intro ? (
          layout.intro.split(/\n\s*\n/).map((para, i) => (
            // Paragraphs keep their order; their place is their key.
            // oxlint-disable-next-line react/no-array-index-key
            <p key={i}>{para}</p>
          ))
        ) : (
          <p className="muted">No intro.</p>
        )}
        {doc.editable && (
          <button type="button" className="btn btn--sm" onClick={() => open({ kind: "intro" })}>
            {layout.intro ? "Edit intro…" : "Add intro…"}
          </button>
        )}
      </div>
    </section>
  );
};
