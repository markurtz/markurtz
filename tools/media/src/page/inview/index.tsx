// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column with nothing picked: In view, the quickest way to a selection. On top, Needs
 * you: what in view is worth doing next (suggestions to check, no place, no alt text and the like).
 * Under it, what is in view by Who, What, Scene, place, camera, day and where it is, with counts.
 * Clicking any line picks its pictures (with Shift or Cmd, as well as those picked), which turns the
 * column into their values, ready to edit. Each part folds; a long part shows its biggest lines
 * first, with the rest a click away.
 *
 * @module
 */

import { type MouseEvent, useMemo, useState } from "react";
import { Section } from "../shared/Section.tsx";
import { useShown } from "../store/media.ts";
import { type Store, useStore } from "../store/store.ts";
import { type Line, needsOf, partsOf } from "./breakdown.ts";
import "./inview.css";

/** How many lines a part shows before Show all. */
const FEW = 6;

/** Lines, each a button that picks its pictures. */
const Lines = (props: {
  readonly lines: readonly Line[];
  readonly store: Store;
  readonly all?: boolean;
}) => (
  <ul className="in-view-lines">
    {(props.all ? props.lines : props.lines.slice(0, FEW)).map((l) => (
      <li key={l.key}>
        <button
          type="button"
          title={l.title}
          onClick={(e: MouseEvent) =>
            props.store.select(l.ids, e.shiftKey || e.metaKey || e.ctrlKey)
          }
        >
          <span>{l.words}</span>
          <small>{l.ids.length}</small>
        </button>
      </li>
    ))}
  </ul>
);

/** One part of the breakdown, folding, with Show all when it is long. */
const Part = (props: {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly Line[];
  readonly store: Store;
}) => {
  const [all, setAll] = useState(false);
  return (
    <Section id={`inview.${props.id}`} title={props.title} summary={props.lines.length}>
      <Lines lines={props.lines} store={props.store} all={all} />
      {props.lines.length > FEW && (
        <button type="button" className="in-view-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${props.lines.length}`}
        </button>
      )}
    </Section>
  );
};

export const InView = () => {
  const shown = useShown();
  const [album, store] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const needs = useMemo(() => needsOf(shown, album, changes), [shown, album, changes]);
  const parts = useMemo(() => partsOf(shown), [shown]);
  return (
    <section className="in-view" aria-label="In view">
      <h2>In view</h2>
      <p className="muted">
        {shown.length} {shown.length === 1 ? "picture" : "pictures"}, none picked. Click a line to
        pick its pictures.
      </p>
      <Section
        id="inview.needs"
        title="Needs you"
        {...(needs.length ? { summary: needs.length } : {})}
      >
        {needs.length ? (
          <Lines lines={needs} store={store} all />
        ) : (
          <p className="muted">Nothing in view needs you.</p>
        )}
      </Section>
      {parts.map((p) => (
        <Part key={p.key} id={p.key} title={p.title} lines={p.lines} store={store} />
      ))}
    </section>
  );
};
