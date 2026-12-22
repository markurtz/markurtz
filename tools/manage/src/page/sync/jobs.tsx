// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A cloud job's preview and its button: every job that changes the cloud or a record is looked at
 * first, and its button runs exactly what the look showed (the server keeps it). Shared by the
 * album column's jobs (Sync, new, rename, delete, links) and the hosts' upkeep.
 *
 * @module
 */

import { useMutation } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { answer, api, useReread } from "../api.ts";
import type { Toast } from "../shared/Overlays.tsx";
import "./sync.css";

/** Says how a job went, in a toast. */
export type Tell = (toast: Omit<Toast, "id">) => void;

/** A preview the server keeps: its id and title, and the host it runs on. */
export interface Kept {
  readonly id: string;
  readonly title: string;
  readonly dev: boolean;
}

/** Which host a preview runs on, as a chip. */
export const Host = ({ dev }: { readonly dev: boolean }) => (
  <span className={`chip ${dev ? "dev" : "production"}`}>{dev ? "Dev" : "Production"}</span>
);

/** Runs a kept preview; deleting a whole album needs its address typed. */
export const runKept = (id: string, typed?: string) =>
  answer(api.cloud[":id"].run.$post({ param: { id }, json: typed === undefined ? {} : { typed } }));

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

/**
 * The foot of a preview: a problem if the run failed, the confirming field for a deletion, and the
 * button that runs it.
 */
export const Confirm = (props: {
  readonly kept: Kept;
  readonly label: string;
  readonly danger?: boolean;
  /** The address to type before a whole album is deleted. */
  readonly typed?: string;
  readonly disabled?: boolean;
  readonly onCancel: () => void;
  readonly onDone: (done: unknown) => void;
}) => {
  const [text, setText] = useState("");
  const run = useMutation({
    mutationFn: () => runKept(props.kept.id, props.typed === undefined ? undefined : text),
    onSuccess: ({ done }) => props.onDone(done),
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    run.mutate();
  };
  return (
    <form onSubmit={submit}>
      {props.typed !== undefined && (
        <label className="confirm-typed">
          Type <code>{props.typed}</code> to delete it for good
          <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </label>
      )}
      {run.error && <p className="callout problem">{run.error.message}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn--ghost btn--sm" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className={`btn btn--sm ${props.danger ? "btn--danger" : "btn--primary"}`}
          disabled={
            run.isPending ||
            props.disabled === true ||
            (props.typed !== undefined && text !== props.typed)
          }
        >
          {run.isPending ? "Working…" : props.label}
        </button>
      </div>
    </form>
  );
};

/** A job's preview as it is shown: with its button and toast, or none when it found nothing to do. */
export type Shown = {
  readonly kept: Kept;
  readonly body: ReactNode;
  /** More, after it ran. */
  readonly after?: (done: unknown) => void;
} & (
  | {
      /** The button that runs it. */
      readonly label: string;
      readonly danger?: boolean;
      readonly typed?: string;
      /** The toast once it ran. */
      readonly done: string;
    }
  | {
      readonly label?: undefined;
      readonly danger?: undefined;
      readonly typed?: undefined;
      readonly done?: undefined;
    }
);

/** A previewed job: its title, what the preview found, and the button. */
export const Previewed = (props: {
  readonly shown: Shown;
  readonly onCancel: () => void;
  readonly onDone: (done: unknown) => void;
}) => (
  <section className="panel cloud-part" aria-label={props.shown.kept.title}>
    <header>
      <h3>{props.shown.kept.title}</h3>
      <Host dev={props.shown.kept.dev} />
    </header>
    {props.shown.body}
    {props.shown.label === undefined ? (
      // Nothing to run: putting it away is all there is.
      <div className="form-actions">
        <button type="button" className="btn btn--sm" onClick={props.onCancel}>
          Done
        </button>
      </div>
    ) : (
      <Confirm
        kept={props.shown.kept}
        label={props.shown.label}
        {...(props.shown.danger ? { danger: true } : {})}
        {...(props.shown.typed === undefined ? {} : { typed: props.shown.typed })}
        onCancel={props.onCancel}
        onDone={props.onDone}
      />
    )}
  </section>
);

/** Asks for a preview, and shows it until it runs or is put away. */
export const usePreview = (onTell: Tell) => {
  const refresh = useReread("cloud");
  const [shown, setShown] = useState<Shown>();
  const ask = useMutation({
    mutationFn: (make: () => Promise<Shown>) => make(),
    onSuccess: (s) => setShown(s),
  });
  const view = shown ? (
    <Previewed
      shown={shown}
      onCancel={() => setShown(undefined)}
      onDone={(done) => {
        refresh();
        if (shown.done) onTell({ text: shown.done });
        setShown(undefined);
        shown.after?.(done);
      }}
    />
  ) : ask.error ? (
    <p className="callout problem">{ask.error.message}</p>
  ) : null;
  return {
    view,
    ask: (make: () => Promise<Shown>) => ask.mutate(make),
    busy: ask.isPending,
    /** Puts the preview away, and any problem asking for it. */
    cancel: () => {
      setShown(undefined);
      ask.reset();
    },
  };
};
