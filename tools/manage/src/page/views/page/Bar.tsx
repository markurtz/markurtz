// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Page view's bar, the site's toolbar with what editing adds: Timeline or Map, the search, one
 * Filter menu (Who, What, Scene, place, photo or film), Sort (oldest first, newest first, A to Z;
 * not on the map), how many show, then Add (a section from the filter or the selection, text, a
 * note or a place) and the edits waiting for the next Sync.
 *
 * @module
 */

import { FACETS, type Sort } from "@markurtz/page-format/compose";
import { type ReactNode, useMemo } from "react";
import { countText } from "../../shared/Progress.tsx";
import { DIVIDER, MenuButton } from "../../shared/Menu.tsx";
import { Popover, usePopover } from "../../shared/Popover.tsx";
import { usePicked } from "../../store/media.ts";
import { usePageView } from "./context.ts";
import { anyOn, choicesOf, FACET_NAMES, onSite, valueWords } from "./model.ts";

/** The sorts, in words, in the order offered. */
export const SORT_NAMES: readonly (readonly [Sort, string])[] = [
  ["oldest", "Oldest first"],
  ["newest", "Newest first"],
  ["az", "A to Z"],
];

/** A row of buttons of which one is on. */
export const Segmented = <T extends string>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly (readonly [T, ReactNode])[];
  readonly onPick: (value: T) => void;
  readonly small?: boolean;
}) => (
  <fieldset className={props.small ? "seg seg--sm" : "seg"}>
    <legend className="vh">{props.label}</legend>
    {props.options.map(([value, words]) => (
      <button
        key={value}
        type="button"
        aria-pressed={props.value === value}
        onClick={() => props.onPick(value)}
      >
        {words}
      </button>
    ))}
  </fieldset>
);

/** The Filter menu: each facet's values with how many each would show, and Clear. */
const FilterMenu = () => {
  const { page, finding, setFinding } = usePageView();
  const pop = usePopover();
  const choices = useMemo(
    () => choicesOf(page.items, finding.filters, finding.words),
    [page.items, finding.filters, finding.words],
  );
  const on = FACETS.reduce((n, f) => n + (finding.filters[f]?.length ?? 0), 0);
  const toggle = (facet: (typeof FACETS)[number], value: string): void => {
    const was = finding.filters[facet] ?? [];
    const now = was.includes(value) ? was.filter((v) => v !== value) : [...was, value];
    setFinding({ filters: { ...finding.filters, [facet]: now } });
  };
  return (
    <>
      <button type="button" className="btn btn--sm" aria-haspopup="dialog" {...pop.button}>
        Filter{on ? <span className="chip-count">{on}</span> : null}
      </button>
      {pop.open && (
        <Popover
          anchor={pop.anchor}
          label="Filter"
          className="page-filter"
          width={300}
          onClose={pop.close}
        >
          {FACETS.filter((f) => choices[f].length).map((facet) => (
            <fieldset key={facet} className="page-facet">
              <legend>{FACET_NAMES[facet]}</legend>
              {choices[facet].map((c) => (
                <label
                  key={c.value}
                  className="page-choice"
                  data-level={c.value.split("|").length - 1}
                >
                  <input type="checkbox" checked={c.on} onChange={() => toggle(facet, c.value)} />
                  <span className="truncate">{valueWords(facet, c.value)}</span>
                  <span className="count">{c.count}</span>
                </label>
              ))}
            </fieldset>
          ))}
          {!FACETS.some((f) => choices[f].length) && (
            <p className="muted">Nothing to filter by: the pictures have no tags or places yet.</p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn btn--sm"
              disabled={!anyOn(finding.filters)}
              onClick={() => setFinding({ filters: {} })}
            >
              Clear
            </button>
          </div>
        </Popover>
      )}
    </>
  );
};

/** The edits waiting for the next Sync: their list, Undo and Discard. */
const EditsMenu = () => {
  const { doc } = usePageView();
  const pop = usePopover();
  const n = doc.edits.length;
  if (!n) return null;
  return (
    <>
      <button
        type="button"
        className="btn btn--sm page-edits"
        aria-haspopup="dialog"
        {...pop.button}
      >
        {countText(n)} page {n === 1 ? "edit" : "edits"}
      </button>
      {pop.open && (
        <Popover
          anchor={pop.anchor}
          label="Page edits"
          className="page-edits-pop"
          width={320}
          align="end"
          onClose={pop.close}
        >
          <p className="muted">Written to the page at the next Sync, newest first.</p>
          <ol className="page-edit-list">
            {doc.edits.toReversed().map((e, i) => (
              // Edits repeat their titles; their place in the list is what they are.
              // oxlint-disable-next-line react/no-array-index-key
              <li key={`${n - i}`} className="truncate">
                {e.title}
              </li>
            ))}
          </ol>
          <div className="form-actions">
            <button type="button" className="btn btn--sm" onClick={doc.undo}>
              Undo last
            </button>
            <button
              type="button"
              className="btn btn--sm btn--danger"
              onClick={() => {
                pop.close();
                doc.discard();
              }}
            >
              Discard all
            </button>
          </div>
        </Popover>
      )}
    </>
  );
};

/** Add: a section from the filter or the selection, or a block. */
const AddMenu = () => {
  const { doc, finding, page, open } = usePageView();
  const picked = usePicked();
  const written = doc.now.layout.flow === "written";
  const numbered = picked.flatMap((p) =>
    [...page.pictures].filter(([ref, q]) => q === p && onSite(ref)).map(([ref]) => ref),
  );
  const block = (type: "text" | "note" | "place", label: string, help: string) => ({
    label,
    help,
    onSelect: () => open({ kind: "new-block", type }),
  });
  return (
    <MenuButton
      label="Add"
      className="btn btn--sm btn--primary"
      align="end"
      width={300}
      items={[
        ...(written
          ? [
              {
                label: "Section",
                help: "A heading and words; blocks go in it.",
                onSelect: () => open({ kind: "new-section", from: "written" }),
              },
            ]
          : [
              {
                label: "Section from the filter",
                help: anyOn(finding.filters)
                  ? "Holds what the filter shows now, wherever it falls."
                  : "Pick Who, What, Scene or a place in Filter first.",
                disabled: !anyOn(finding.filters),
                onSelect: () => open({ kind: "new-section", from: "filter" }),
              },
              {
                label: "Section from the selection",
                help: numbered.length
                  ? `Holds the ${countText(numbered.length)} ${numbered.length === 1 ? "picture" : "pictures"} selected.`
                  : "Select pictures on the site first.",
                disabled: !numbered.length,
                onSelect: () =>
                  open({ kind: "new-section", from: "selection", rule: { items: numbered } }),
              },
            ]),
        DIVIDER,
        block("text", "Text", "A paragraph or more, the page's full width."),
        block("note", "Note", "A short aside, set apart."),
        block("place", "Place", "A place, a route or a map."),
      ]}
    >
      Add
    </MenuButton>
  );
};

/** The Page view's bar. */
export const PageBar = () => {
  const { composed, finding, setFinding, doc } = usePageView();
  const map = finding.tab === "map";
  return (
    <div className="page-bar">
      <Segmented
        label="Tab"
        value={finding.tab}
        options={[
          ["timeline", "Timeline"],
          ["map", "Map"],
        ]}
        onPick={(tab) => setFinding({ tab })}
      />
      <input
        type="search"
        data-search
        placeholder="Search  /"
        aria-label="Search the page"
        aria-keyshortcuts="/"
        value={finding.words}
        onChange={(e) => setFinding({ words: e.target.value })}
      />
      <FilterMenu />
      {/* The map has no order: Sort leaves the bar while it shows. */}
      {!map && (
        <MenuButton
          label="Sort"
          className="btn btn--sm"
          width={200}
          items={SORT_NAMES.map(([sort, words]) => ({
            label: words,
            checked: finding.sort === sort,
            onSelect: () => setFinding({ sort }),
          }))}
        >
          {SORT_NAMES.find(([s]) => s === finding.sort)?.[1] ?? "Sort"}
        </MenuButton>
      )}
      <span className="count" aria-live="polite">
        {composed.shown === composed.total
          ? `${countText(composed.total)} ${composed.total === 1 ? "item" : "items"}`
          : `${countText(composed.shown)} of ${countText(composed.total)}`}
      </span>
      <span className="page-bar-gap" />
      <EditsMenu />
      {doc.editable && <AddMenu />}
    </div>
  );
};
