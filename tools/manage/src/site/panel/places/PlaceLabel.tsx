// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A place's line as a row or a screen shows it: the name and the point, and a spark whose hover
 * says where it came from and the whole place. A place set by hand has no spark: it is yours.
 *
 * @module
 */

import { Icon } from "../kit/icons.tsx";
import { Hint } from "../kit/parts.tsx";
import type { PlaceLine } from "./line.ts";

/** A place's line, short or whole. */
export const PlaceLabel = ({
  line,
  whole = false,
}: {
  readonly line: PlaceLine;
  /** Every name and the point to a hundredth, as a picture's own screen shows it. */
  readonly whole?: boolean;
}) => {
  const names = whole ? line.names.whole : line.names.short;
  // With neither a name nor a point, the line's own words ("No place") stand where a point would.
  const point =
    (whole ? line.pointText.whole : line.pointText.short) ??
    (names ? undefined : whole ? line.whole : line.short);
  return (
    <span className={line.source === "guess" ? "pl-line guess" : "pl-line"}>
      {line.sourceText && line.source !== "you" ? (
        <Hint text={`${line.sourceText} · ${line.whole}`} className="pl-src">
          {line.source === "guess" ? <span className="pl-q">?</span> : <Icon name="spark" />}
        </Hint>
      ) : null}
      {names ? <b>{names}</b> : null}
      {point ? <span className="pl-pt">{point}</span> : null}
    </span>
  );
};
