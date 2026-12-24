// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A facts page's section of gear rows (Toolkit's Photography, Workshop, Computing) at Wide and
 * Full: one table, a line for each kind of gear with its summary and its counts of things in use
 * and no longer used, each opening the row's editor. At Panel the section keeps its rows.
 *
 * @module
 */

import type { PageView } from "../api.ts";
import { useDock } from "../kit/dock.ts";
import type { SectionPartProps } from "../registry.ts";
import { GEAR_WORDS } from "./words.ts";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One gear row, as its line of the table shows it. */
export interface GearLine {
  /** Its place in the page's body. */
  readonly n: number;
  readonly name: string;
  readonly summary: string;
  readonly hidden: boolean;
  /** Its things in use, across its groups. */
  readonly inUse: number;
  readonly past: number;
}

/** The rows of the section at `n`, up to the next section: each gear row's line; none if any isn't one. */
export const gearLinesOf = (page: PageView, n: number): GearLine[] => {
  const body: unknown[] = Array.isArray(page.doc["body"]) ? page.doc["body"] : [];
  const lines: GearLine[] = [];
  for (let i = n + 1; i < body.length; i++) {
    const row = body[i];
    if (!isRecord(row) || "section" in row) break;
    if (!("gear" in row)) return [];
    const groups = isRecord(row["groups"]) ? Object.values(row["groups"]) : [];
    lines.push({
      n: i,
      name: typeof row["gear"] === "string" ? row["gear"] : "",
      summary: typeof row["summary"] === "string" ? row["summary"] : "",
      hidden: row["hidden"] === true,
      inUse: groups.reduce<number>((sum, g) => sum + (Array.isArray(g) ? g.length : 0), 0),
      past: Array.isArray(row["past"]) ? row["past"].length : 0,
    });
  }
  return lines;
};

/** Whether the section at `n` is all gear, so this part draws its rows past Panel. */
export const takesGear = (page: PageView, n: number): boolean =>
  n >= 0 && gearLinesOf(page, n).length > 0;

export const GearSection = ({ page, n, go }: SectionPartProps) => {
  const dock = useDock();
  if (dock === "panel") return null;
  const lines = gearLinesOf(page, n);
  if (!lines.length) return null;
  return (
    <div className="entry-table-box gear-table-box">
      <table className="entry-table gear-table">
        <thead>
          <tr>
            <th scope="col">{GEAR_WORDS.name}</th>
            <th scope="col">{GEAR_WORDS.summary}</th>
            <th scope="col" className="num">
              {GEAR_WORDS.groups}
            </th>
            <th scope="col" className="num">
              {GEAR_WORDS.past}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.n}>
              <th scope="row">
                <button
                  type="button"
                  className="entry-table-open"
                  onClick={() => go({ name: "row", row: `body.${l.n}` })}
                >
                  {l.name || GEAR_WORDS.unnamed}
                </button>
                {l.hidden ? <span className="tag">{GEAR_WORDS.hidden}</span> : null}
              </th>
              <td className="gear-summary">{l.summary}</td>
              <td className="num">{l.inUse}</td>
              <td className="num">{l.past || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
