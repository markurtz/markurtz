// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/** A count as the window writes it: "1,204". */
export const countText = (n: number): string => n.toLocaleString("en-US");

/**
 * A progress bar the width of its box, with how far under it ("1,204 of 1,940"); with no total, a
 * bar that only says it is working.
 */
export const Progress = (props: {
  readonly label: string;
  readonly done?: number;
  readonly total?: number;
}) => {
  const known = props.total !== undefined && props.total > 0;
  return (
    <div className="progress">
      {known ? (
        <progress aria-label={props.label} max={props.total} value={props.done ?? 0} />
      ) : (
        <progress aria-label={props.label} />
      )}
      <small className="progress-count">
        {known ? `${countText(props.done ?? 0)} of ${countText(props.total as number)}` : "Working"}
      </small>
    </div>
  );
};
