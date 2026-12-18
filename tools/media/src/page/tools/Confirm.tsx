// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

/** A preview to confirm: what it would do, and the button that does it. */
export interface Asked {
  readonly body: ReactNode;
  /** The button's words; none when there is nothing to do. */
  readonly label?: string;
  readonly danger?: boolean;
  /** Does it, once confirmed. */
  readonly run: () => Promise<unknown>;
  /** What to say once it is done. */
  readonly done: string;
}

/**
 * Asks for a preview and shows it until it is confirmed or put away: nothing runs before the
 * person has seen what it does.
 */
export const useAsked = (onDone: (said: string) => void) => {
  const [shown, setShown] = useState<Asked>();
  const ask = useMutation({
    mutationFn: (make: () => Promise<Asked>) => make(),
    onSuccess: setShown,
  });
  const run = useMutation({
    mutationFn: (asked: Asked) => asked.run(),
    onSuccess: (_, asked) => {
      onDone(asked.done);
      setShown(undefined);
    },
  });
  const view = shown ? (
    <div className="asked">
      {shown.body}
      {run.error && <p className="callout problem">{run.error.message}</p>}
      <div className="form-actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => setShown(undefined)}
        >
          {shown.label ? "Cancel" : "Done"}
        </button>
        {shown.label && (
          <button
            type="button"
            className={`btn btn--sm ${shown.danger ? "btn--danger" : "btn--primary"}`}
            disabled={run.isPending}
            onClick={() => run.mutate(shown)}
          >
            {run.isPending ? "Working…" : shown.label}
          </button>
        )}
      </div>
    </div>
  ) : ask.error ? (
    <p className="callout problem">{ask.error.message}</p>
  ) : null;
  return {
    view,
    ask: (make: () => Promise<Asked>) => ask.mutate(make),
    busy: ask.isPending || run.isPending,
  };
};

/** A list under a heading, or nothing when empty. */
export const Listed = (props: {
  readonly title: string;
  readonly items: readonly string[];
  readonly tone?: "warn" | "problem";
}) =>
  props.items.length ? (
    <div className={`callout${props.tone ? ` ${props.tone}` : ""}`}>
      <strong>{props.title}</strong>
      <ul>
        {props.items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  ) : null;
