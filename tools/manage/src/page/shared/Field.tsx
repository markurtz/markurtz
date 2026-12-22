// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Form parts: a field (its name over its box, a help line under it, and what is wrong with it)
 * and a switch (a named on or off, with its own help line).
 *
 * @module
 */

import { type ReactNode, useId } from "react";

/** What a field's box takes to be named and described. */
export interface FieldIds {
  readonly id: string;
  readonly "aria-describedby"?: string;
  readonly "aria-invalid"?: true;
}

/** A field: its name, its box (made by `control` with the ids it takes), help and error. */
export const Field = (props: {
  readonly label: string;
  readonly help?: string;
  readonly error?: string | undefined;
  readonly control: (ids: FieldIds) => ReactNode;
}) => {
  const id = useId();
  const described = [props.help && `${id}-help`, props.error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field" data-invalid={props.error ? true : undefined}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {props.control({
        id,
        ...(described ? { "aria-describedby": described } : {}),
        ...(props.error ? { "aria-invalid": true as const } : {}),
      })}
      {props.help && (
        <small id={`${id}-help`} className="field-help">
          {props.help}
        </small>
      )}
      {props.error && (
        <small id={`${id}-error`} className="field-error">
          {props.error}
        </small>
      )}
    </div>
  );
};

/** A switch: a name that is on or off, with a help line. */
export const Switch = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
  readonly help?: string;
  readonly disabled?: boolean;
}) => {
  const help = useId();
  return (
    <div className="switch-field">
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={props.checked}
        disabled={props.disabled}
        {...(props.help ? { "aria-describedby": help } : {})}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">{props.label}</span>
      </button>
      {props.help && (
        <small id={help} className="field-help">
          {props.help}
        </small>
      )}
    </div>
  );
};
