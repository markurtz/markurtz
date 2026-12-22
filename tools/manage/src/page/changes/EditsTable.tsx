// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { ReactNode } from "react";
import { Truncate } from "../shared/Tip.tsx";
import "./changes.css";

/** One value a confirmation writes. */
export interface EditLine {
  readonly key: string;
  /** The picture's name, on the first of its lines only. */
  readonly picture?: string | undefined;
  /** A small preview beside the name. */
  readonly thumb?: string | undefined;
  readonly fact: string;
  readonly now: string;
  readonly after: string;
  /** More under the value after, such as "changed since". */
  readonly note?: ReactNode;
  /** A box to take the line or leave it, for a choice. */
  readonly check?: { readonly checked: boolean; readonly onChange: () => void } | undefined;
}

/**
 * What a confirmation writes, as a table: a row a value, with its picture, fact, the value now
 * and after. A picture's name shows on its first row only.
 */
export const EditsTable = (props: {
  readonly lines: readonly EditLine[];
  readonly choose?: boolean;
}) => (
  <table className="edits-table">
    <thead>
      <tr>
        {props.choose && (
          <th scope="col">
            <span className="vh">Write</span>
          </th>
        )}
        <th scope="col">Picture</th>
        <th scope="col">Fact</th>
        <th scope="col">Now</th>
        <th scope="col">After</th>
      </tr>
    </thead>
    <tbody>
      {props.lines.map((l) => (
        <tr key={l.key} data-first={l.picture === undefined ? undefined : true}>
          {props.choose && (
            <td>
              {l.check && (
                <input
                  type="checkbox"
                  aria-label={`Write ${l.fact}${l.picture ? ` for ${l.picture}` : ""}`}
                  checked={l.check.checked}
                  onChange={l.check.onChange}
                />
              )}
            </td>
          )}
          <td className="edits-picture">
            {l.picture !== undefined && (
              <span>
                {l.thumb && <img src={l.thumb} alt="" />}
                <Truncate text={l.picture} />
              </span>
            )}
          </td>
          <td>{l.fact}</td>
          <td>
            <del>{l.now || "Not set"}</del>
          </td>
          <td>
            <ins>{l.after || "Not set"}</ins>
            {l.note}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);
