// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A list page's entries as a table, for edits across many at once: each entry a row with its
 * title, date, draft and pin, and the kind's labels as menus. Each edit writes that entry's own
 * page.yaml at once, one after another, and the table reads the entries again. It opens the panel
 * to its wide size, and gives it back as it goes.
 *
 * @module
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { kindNamed } from "@markurtz/content/kinds";
import { readSite, type Site } from "@markurtz/content/site";
import { type Edit, readSettings, writePage } from "../api.ts";
import { type FieldSpec, specsOf, valueAt } from "../fields/spec.ts";
import { Typed } from "../fields/typed.tsx";
import { useWide } from "../registry.ts";
import type { Screen } from "../state.ts";
import type { Entry } from "./api.ts";
import { entryRow, Marks, useEntries } from "./EntryList.tsx";
import { STRUCTURE } from "./words.ts";

/** The kind's facts a table shows as columns: its labels, at most four. */
export const columnsOf = (kind: string, site: Site): FieldSpec[] =>
  specsOf(kindNamed(kind), site)
    .filter((s) => s.type === "label" && s.choices && s.choices.length > 0)
    .slice(0, 4);

/** An entry's document, as the column specs read it: its shared keys and its facts. */
const shortOf = (e: Entry): Record<string, unknown> => ({
  title: e.title,
  ...(e.date !== undefined && { date: e.date }),
  facts: e.facts,
});

export const Table = ({
  kinds,
  where,
  go,
}: {
  readonly kinds: readonly string[];
  readonly where?: Readonly<Record<string, unknown>> | undefined;
  readonly go?: ((screen: Screen) => void) | undefined;
}) => {
  useWide();
  const { entries, failed, read } = useEntries(kinds, where);
  const [site, setSite] = useState<Site>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let live = true;
    void readSettings()
      .then((s) => live && setSite(readSite(s.raw)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const columns = useMemo(() => (site && kinds[0] ? columnsOf(kinds[0], site) : []), [site, kinds]);
  // Writes go one after another, each over the version the last read gave.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const write = (entry: Entry, edits: readonly Edit[]): void => {
    queue.current = queue.current.then(async () => {
      const wrote = await writePage(`${entry.address}/`, entry.stamp, edits).catch(
        (e: unknown) => ({ ok: false as const, clash: false as const, message: String(e) }),
      );
      if (!wrote.ok) setProblem(wrote.clash ? STRUCTURE.tableClash : wrote.message);
      else setProblem(undefined);
      return read();
    });
  };
  if (failed) return <p className="quiet">{`${STRUCTURE.unreadEntries}: ${failed}`}</p>;
  if (!entries) return <p className="quiet">{STRUCTURE.loadingEntries}</p>;
  return (
    <div className="table-box">
      <p className="field-help">{STRUCTURE.tableHelp}</p>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="table-scroll">
        <table className="entries-table">
          <thead>
            <tr>
              <th scope="col">{STRUCTURE.tableTitle}</th>
              <th scope="col">{STRUCTURE.tableDate}</th>
              {columns.map((c) => (
                <th key={c.id} scope="col">
                  {c.label}
                </th>
              ))}
              <th scope="col">{STRUCTURE.tablePin}</th>
              <th scope="col">{STRUCTURE.tableDraft}</th>
            </tr>
          </thead>
          <tbody>
            {entries.entries.map((e) => (
              <tr key={e.folder}>
                <th scope="row">
                  <span className="cell-title">
                    <Typed
                      field={`title-${e.folder}`}
                      aria-label={`${STRUCTURE.tableTitle}: ${e.title}`}
                      value={e.title}
                      commit={(w) => w.trim() && write(e, [{ path: ["title"], value: w.trim() }])}
                    />
                    {e.page ? (
                      <a
                        href={`${e.address}/`}
                        className="tool small"
                        aria-label={STRUCTURE.openPage(e.title)}
                      >
                        ↗
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="tool small"
                        aria-label={`${STRUCTURE.entryFacts}: ${e.title}`}
                        onClick={() => go?.({ name: "row", row: entryRow(e.folder) })}
                      >
                        ›
                      </button>
                    )}
                    <Marks entry={e} />
                  </span>
                </th>
                <td>
                  <Typed
                    field={`date-${e.folder}`}
                    aria-label={`${STRUCTURE.tableDate}: ${e.title}`}
                    size={10}
                    value={e.date ?? ""}
                    commit={(w) =>
                      write(e, [
                        {
                          path: ["date"],
                          value: /^\d{4}$/.test(w.trim())
                            ? Number(w.trim())
                            : w.trim() || undefined,
                        },
                      ])
                    }
                  />
                </td>
                {columns.map((c) => {
                  const now = valueAt(shortOf(e), c.path);
                  return (
                    <td key={c.id}>
                      <select
                        aria-label={`${c.label}: ${e.title}`}
                        value={typeof now === "string" ? now : ""}
                        onChange={(ev) =>
                          write(e, [{ path: c.path, value: ev.target.value || undefined }])
                        }
                      >
                        {c.required ? null : <option value="">—</option>}
                        {(c.choices ?? []).map((ch) => (
                          <option key={ch.value} value={ch.value}>
                            {ch.words}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${STRUCTURE.tablePin}: ${e.title}`}
                    checked={e.pin === true}
                    onChange={(ev) =>
                      write(e, [{ path: ["pin"], value: ev.target.checked || undefined }])
                    }
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${STRUCTURE.tableDraft}: ${e.title}`}
                    checked={e.draft === true}
                    onChange={(ev) =>
                      write(e, [{ path: ["draft"], value: ev.target.checked || undefined }])
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
