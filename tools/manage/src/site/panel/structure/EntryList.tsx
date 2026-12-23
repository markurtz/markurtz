// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A list page's entries, under its list's row, in the site's order. Where the kind keeps an order
 * (software, papers, talks, roles, projects), each entry has a grip: dragging it sets the entries'
 * `order`, and the site lists them that way. An entry with a page of its own is a link the site goes
 * to, and the panel follows; a card-only entry opens its details in the panel.
 *
 * @module
 */

import { useCallback, useEffect, useState } from "react";
import { Icon } from "../icon.tsx";
import type { Screen } from "../state.ts";
import { type Entries, type Entry, readEntries, writeOrder } from "./api.ts";
import { Said, useSortable } from "./sortable.tsx";
import { STRUCTURE } from "./words.ts";

/** The screen of a card-only entry's details, by its folder. */
export const entryRow = (folder: string): string => `entry:${folder}`;

/** The folder an entry's screen is for, if a row id names one. */
export const entryOf = (row: string): string | undefined =>
  row.startsWith("entry:") ? row.slice("entry:".length) : undefined;

/** A list with item `i` moved to place `to` (the index it goes before, as the list is now). */
export const movedTo = <T,>(list: readonly T[], i: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(i, 1);
  next.splice(to > i ? to - 1 : to, 0, item as T);
  return next;
};

/** The entries of some kinds, read when shown and after each change of order. */
export const useEntries = (kinds: readonly string[], where?: Readonly<Record<string, unknown>>) => {
  const [entries, setEntries] = useState<Entries>();
  const [failed, setFailed] = useState<string>();
  const key = `${kinds.join(",")}|${JSON.stringify(where ?? {})}`;
  const read = useCallback(async (): Promise<void> => {
    try {
      const [k, w] = key.split("|") as [string, string];
      const got = await readEntries(k.split(","), JSON.parse(w) as Record<string, unknown>);
      setEntries(got);
      setFailed(undefined);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }, [key]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- an outside system, read once per list
    void read();
    // Another window, VS Code or a merged change may change them: read again on coming back.
    const back = (): void => void read();
    globalThis.addEventListener("focus", back);
    return () => globalThis.removeEventListener("focus", back);
  }, [read]);
  return { entries, failed, read, setEntries };
};

/** Marks beside an entry's title: Draft, pinned. */
export const Marks = ({ entry }: { readonly entry: Entry }) => (
  <>
    {entry.draft ? <span className="tag draft">{STRUCTURE.draft}</span> : null}
    {entry.pin ? (
      <span className="tag" title={STRUCTURE.tablePin}>
        <Icon name="pin" />
        <span className="visually-hidden">{STRUCTURE.tablePin}</span>
      </span>
    ) : null}
  </>
);

export const EntryList = ({
  kinds,
  where,
  go,
  onTable,
}: {
  readonly kinds: readonly string[];
  readonly where?: Readonly<Record<string, unknown>> | undefined;
  readonly go: (screen: Screen) => void;
  readonly onTable: () => void;
}) => {
  const { entries, failed, read, setEntries } = useEntries(kinds, where);
  const [saying, setSaying] = useState<string>();
  const list = entries?.entries ?? [];
  const sort = useSortable({
    count: list.length,
    placesOf: (i) =>
      entries?.ordered
        ? Array.from({ length: list.length + 1 }, (_, to) => to).filter(
            (to) => to !== i && to !== i + 1,
          )
        : [],
    nameOf: (i) => list[i]?.title ?? "",
    onMove: (i, to) => {
      // Rows show only once the entries are read.
      const next = movedTo(list, i, to);
      setEntries((was) => was && { ...was, entries: next });
      void writeOrder(next)
        .then(read)
        .catch((e: unknown) => {
          setSaying(e instanceof Error ? e.message : String(e));
          void read();
        });
    },
  });
  if (failed)
    return <p className="quiet entries-note">{`${STRUCTURE.unreadEntries}: ${failed}`}</p>;
  if (!entries) return <p className="quiet entries-note">{STRUCTURE.loadingEntries}</p>;
  return (
    <div className="entries">
      <div className="entries-head">
        <p className="quiet">{entries.ordered ? STRUCTURE.orderHelp : STRUCTURE.byDate}</p>
        <button type="button" className="pill" onClick={onTable}>
          {STRUCTURE.table}
        </button>
      </div>
      {saying ? <p className="field-error">{saying}</p> : null}
      {list.length === 0 ? <p className="quiet">{STRUCTURE.noEntries}</p> : null}
      <ul className="rows entry-rows" aria-label={kinds.join(", ")}>
        {list.map((entry, i) => (
          <li
            key={entry.folder}
            ref={sort.rowRef(i)}
            className="row-item"
            data-lifted={sort.lifted === i || undefined}
            data-drop={sort.line === i || undefined}
          >
            <div className="row-line">
              {entries.ordered ? (
                <button
                  type="button"
                  className="grip"
                  aria-label={STRUCTURE.move(entry.title)}
                  aria-describedby="manage-move-help"
                  {...sort.gripProps(i)}
                >
                  <svg className="grip-dots" viewBox="0 0 8 14" aria-hidden="true">
                    {[2, 7, 12].flatMap((y) => [
                      <circle key={`a${y}`} cx="2" cy={y} r="1.2" />,
                      <circle key={`b${y}`} cx="6" cy={y} r="1.2" />,
                    ])}
                  </svg>
                </button>
              ) : (
                <span className="grip-space" />
              )}
              {entry.page ? (
                <a className="row" href={`${entry.address}/`} onKeyDown={sort.rowKeys(i)}>
                  <span className="row-name">{entry.title}</span>
                  <span className="row-marks">
                    <Marks entry={entry} />
                  </span>
                  <Icon name="arrow-up-right" />
                </a>
              ) : (
                <button
                  type="button"
                  className="row"
                  onClick={() => go({ name: "row", row: entryRow(entry.folder) })}
                  onKeyDown={sort.rowKeys(i)}
                >
                  <span className="row-name">{entry.title}</span>
                  <span className="row-marks">
                    <Marks entry={entry} />
                  </span>
                  <Icon name="arrow-right" />
                </button>
              )}
            </div>
          </li>
        ))}
        {sort.line === list.length ? <li className="row-item drop-end" aria-hidden="true" /> : null}
      </ul>
      <Said words={sort.said} />
    </div>
  );
};
