// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Chips: round labels in a line. A toggle chip is on or off (a quick filter); a removable chip
 * holds something chosen, such as an active filter or a tag, with × to take it away. Either may
 * carry a count.
 *
 * @module
 */

import type { ReactNode } from "react";
import { Truncate } from "./Tip.tsx";

/** A chip that is on or off. */
export const ToggleChip = (props: {
  readonly children?: ReactNode;
  readonly pressed: boolean;
  readonly onClick: () => void;
  readonly count?: number;
}) => (
  <button type="button" className="chip" aria-pressed={props.pressed} onClick={props.onClick}>
    {props.children}
    {props.count !== undefined && <span className="chip-count">{props.count}</span>}
  </button>
);

/** A chip holding something chosen, with × to take it away. */
export const RemovableChip = (props: {
  /** What it holds, cut short when long and then shown in full in a tip. */
  readonly text: string;
  /** The full name of what it holds, read out with Remove, such as "Sync: Pending". */
  readonly title?: string;
  readonly onRemove: () => void;
}) => (
  <span className="chip chip--removable">
    <Truncate text={props.text} />
    <button
      type="button"
      className="chip-remove"
      aria-label={`Remove ${props.title ?? props.text}`}
      onClick={props.onRemove}
    >
      <span aria-hidden="true">×</span>
    </button>
  </span>
);
