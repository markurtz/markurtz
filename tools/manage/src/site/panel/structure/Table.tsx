// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A list page's entries as a table, at the Wide and Full widths: each entry a line with its title,
 * its years, the kind's labels as columns and its pin. A line opens its entry: its own screen, or
 * at Full its form beside the table. The table reads; the entry's form writes.
 *
 * @module
 */

import type { Kind } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { type FieldSpec, specsOf } from "../fields/spec.ts";
import { Icon } from "../kit/icons.tsx";
import type { Entry } from "./api.ts";
import { ENTRY } from "./entry-words.ts";

/**
 * Whether a fact reads well as a few words on a line: a label or a choice with words of its own.
 * Organizations are left out: their names are kept with my roles, not in site.yaml.
 */
export const isShort = (s: FieldSpec): boolean =>
  (s.type === "label" || s.type === "choice") &&
  (s.choices?.length ?? 0) > 0 &&
  s.labels !== "orgs";

/** The kind's facts a table shows as columns: its labels, at most four, the needed ones first. */
export const columnsOf = (kind: Kind, site: Site): FieldSpec[] =>
  specsOf(kind, site)
    .filter(isShort)
    .toSorted((a, b) => Number(b.required) - Number(a.required))
    .slice(0, 4);

/** A date's year, as written: its first four figures. */
const year = (v: unknown): string | undefined =>
  v === undefined || v === null || v === "" ? undefined : String(v).slice(0, 4);

/** The years an entry's card shows: one year, or a span's "2019 to 2022". */
export const yearsOf = (date: unknown, until: unknown): string | undefined => {
  const from = year(date);
  const to = year(until);
  if (!from) return undefined;
  return to && to !== from ? ENTRY.span(from, to) : from;
};

/** How an entry stands, as a word in its color; nothing while it is ready or unread. */
export const StateMark = ({ entry }: { readonly entry: Entry }) =>
  entry.state && entry.state !== "ready" ? (
    <span className={`tag state-${entry.state.replace(" ", "-")}`}>
      {ENTRY.states[entry.state]}
    </span>
  ) : null;

/** A label's words for a value: its words in site.yaml, else the value as written. */
export const labelWords = (spec: FieldSpec, value: unknown): string =>
  value === undefined || value === null || value === ""
    ? ""
    : (spec.choices?.find((c) => c.value === String(value))?.words ?? String(value));

export const EntryTable = ({
  entries,
  columns,
  open,
  onOpen,
  label,
  opensBeside,
}: {
  readonly entries: readonly Entry[];
  readonly columns: readonly FieldSpec[];
  /** The entry open beside the table, marked. */
  readonly open?: string | undefined;
  readonly onOpen: (entry: Entry) => void;
  /** What the table lists, for a screen reader. */
  readonly label: string;
  /**
   * An entry with a page of its own is a link to it at every width; where the entry opens beside the
   * table (Full), a plain click opens it there, and a link's own ways (a new tab) still go to it.
   */
  readonly opensBeside?: boolean;
}) => {
  // A list whose entries keep pictures says how many each has.
  const counted = entries.some((e) => e.pictures !== undefined);
  return (
    <div className="entry-table-box">
      <table className="entry-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">{ENTRY.tableTitle}</th>
            <th scope="col">{ENTRY.tableYears}</th>
            {counted ? <th scope="col">{ENTRY.tablePictures}</th> : null}
            <th scope="col">{ENTRY.tableState}</th>
            {columns.map((c, i) => (
              <th key={c.id} scope="col" data-col={i}>
                {ENTRY.columns[c.path.at(-1) ?? ""] ?? c.label}
              </th>
            ))}
            <th scope="col" className="entry-table-mark">
              <Icon name="star" />
              <span className="vh">{ENTRY.pinned}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.folder} aria-current={e.folder === open || undefined}>
              <th scope="row">
                {e.page ? (
                  <a
                    className="entry-table-open"
                    href={`${e.address}/`}
                    data-entry={e.folder}
                    onClick={(click) => {
                      const plain =
                        click.button === 0 &&
                        !click.metaKey &&
                        !click.ctrlKey &&
                        !click.shiftKey &&
                        !click.altKey;
                      if (!opensBeside || !plain) return;
                      click.preventDefault();
                      onOpen(e);
                    }}
                  >
                    <span>{e.title}</span>
                    {opensBeside ? null : <Icon name="external" />}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="entry-table-open"
                    data-entry={e.folder}
                    onClick={() => onOpen(e)}
                  >
                    <span>{e.title}</span>
                  </button>
                )}
                {e.draft ? <span className="tag draft">{ENTRY.draft}</span> : null}
              </th>
              <td className="entry-table-years">{yearsOf(e.date, e.until) ?? ""}</td>
              {counted ? <td className="entry-table-count">{e.pictures ?? ""}</td> : null}
              <td className="entry-table-state">
                {e.state && e.state !== "ready" ? (
                  <StateMark entry={e} />
                ) : e.state ? (
                  ENTRY.states.ready
                ) : (
                  ""
                )}
              </td>
              {columns.map((c, i) => (
                <td key={c.id} data-col={i}>
                  {labelWords(c, e.facts[c.path.at(-1) ?? ""])}
                </td>
              ))}
              <td className="entry-table-mark">
                {e.pin ? (
                  <span className="entry-pin" title={ENTRY.pinned}>
                    <Icon name="star" />
                    <span className="vh">{ENTRY.pinned}</span>
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
