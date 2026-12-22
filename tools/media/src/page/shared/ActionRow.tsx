// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type ReactNode, useId } from "react";

/**
 * An action in a list: a button named for its result, with one help line beside it that says
 * more. The name never relies on the help, which is read out as the button's description.
 */
export const ActionRow = (props: {
  readonly label: string;
  readonly help: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  /** More at the row's end, such as a count. */
  readonly children?: ReactNode;
}) => {
  const help = useId();
  return (
    <div className="action-row">
      <button
        type="button"
        className="btn btn--sm"
        aria-describedby={help}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        {props.label}
      </button>
      <small id={help} className="field-help">
        {props.help}
      </small>
      {props.children}
    </div>
  );
};
