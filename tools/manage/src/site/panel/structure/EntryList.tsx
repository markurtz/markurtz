// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A list page's entries, under its list's row, in the site's order: pinned first, then newest
 * first. Nothing is ordered by hand. An entry with a page of its own is a link the site goes to,
 * and the panel follows; a card-only entry opens its details in the panel.
 *
 * @module
 */

import { useCallback, useEffect, useState } from "react";
import { Icon } from "../icon.tsx";
import type { Screen } from "../state.ts";
import { type Entries, type Entry, readEntries } from "./api.ts";
import { STRUCTURE } from "./words.ts";

/** The screen of a card-only entry's details, by its folder. */
export const entryRow = (folder: string): string => `entry:${folder}`;

/** The folder an entry's screen is for, if a row id names one. */
export const entryOf = (row: string): string | undefined =>
  row.startsWith("entry:") ? row.slice("entry:".length) : undefined;

/** The entries of some kinds, read when shown and on coming back to the window. */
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
        <span className="vh">{STRUCTURE.tablePin}</span>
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
  const { entries, failed } = useEntries(kinds, where);
  const list = entries?.entries ?? [];
  if (failed)
    return <p className="quiet entries-note">{`${STRUCTURE.unreadEntries}: ${failed}`}</p>;
  if (!entries) return <p className="quiet entries-note">{STRUCTURE.loadingEntries}</p>;
  return (
    <div className="entries">
      <div className="entries-head">
        <p className="quiet">{STRUCTURE.byDate}</p>
        <button type="button" className="pill" onClick={onTable}>
          {STRUCTURE.table}
        </button>
      </div>
      {list.length === 0 ? <p className="quiet">{STRUCTURE.noEntries}</p> : null}
      <ul className="rows entry-rows" aria-label={kinds.join(", ")}>
        {list.map((entry) => (
          <li key={entry.folder} className="row-item">
            <div className="row-line">
              {entry.page ? (
                <a className="row" href={`${entry.address}/`}>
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
      </ul>
    </div>
  );
};
