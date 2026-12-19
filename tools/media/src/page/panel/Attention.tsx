// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column's lists of what to do: Needs attention, a row a kind with the fix beside it;
 * Unsaved edits, a row an edit with the value before and after and an undo; and Suggestions,
 * with where each came from, Accept and Dismiss.
 *
 * @module
 */

import { useMemo, useState } from "react";
import type { Picture } from "../api.ts";
import { useDropChange, useKept, useVerdicts } from "../changes/index.tsx";
import { conflictsOf, factName, textOf } from "../changes/model.ts";
import { Dialog } from "../shared/Dialog.tsx";
import { IconButton, Truncate, useTip } from "../shared/Tip.tsx";
import { nameOf } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import type { Fix, Row } from "./attention.ts";
import { type EditRow, editRowsOf, without } from "./edits.ts";

/** What a fix does: select its pictures, then open its editor. */
export type OnFix = (ids: readonly string[], to: Fix) => void;

/** A row's name: a button that selects its pictures, with what it means in a tip. */
const RowName = (props: {
  readonly name: string;
  readonly help: string;
  readonly onSelect?: (() => void) | undefined;
  readonly children?: React.ReactNode;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(props.help);
  return (
    <>
      <button
        type="button"
        className="row-name"
        {...tip}
        disabled={!props.onSelect}
        onClick={props.onSelect}
      >
        <Truncate text={props.name} />
        {props.children}
      </button>
      {shown}
    </>
  );
};

/**
 * Needs attention: a row a kind, with how many it affects (of how many, for a selection), what one
 * picture lacks, and the fix. Clicking a row's name selects the pictures it affects.
 */
export const AttentionRows = (props: {
  readonly rows: readonly Row[];
  /** How many pictures the rows are counted from, for "3 of 5"; none to show the count alone. */
  readonly of?: number;
  readonly onFix: OnFix;
}) => {
  const [, store] = useStore((s) => s.album);
  return (
    <ul className="attention" aria-label="Needs attention">
      {props.rows.map((r) => {
        const all = props.of !== undefined && r.ids.length === props.of;
        return (
          <li key={r.kind.id} data-kind={r.kind.id}>
            <span className="attention-mark" aria-hidden="true" />
            <RowName
              name={r.kind.name}
              help={r.kind.help}
              onSelect={all ? undefined : () => store.select(r.ids)}
            >
              {r.detail ? (
                <small className="truncate">{r.detail}</small>
              ) : props.of === 1 ? null : (
                <small>
                  {props.of === undefined ? r.ids.length : `${r.ids.length} of ${props.of}`}
                </small>
              )}
            </RowName>
            {r.kind.fix && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() =>
                  props.onFix(r.ids, (r.kind.fix as NonNullable<Row["kind"]["fix"]>).to)
                }
              >
                {r.kind.fix.name}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/**
 * The values changed in the files since an edit was made against them: each with Keep my edit
 * (it writes over the file's) or Use the file's value (the edit goes for that picture).
 */
export const ChangedSince = ({ pictures }: { readonly pictures: readonly Picture[] }) => {
  const [changes] = useStore((s) => s.changes);
  const { putBack } = useVerdicts();
  const since = conflictsOf(changes, pictures);
  if (!since.length) return null;
  return (
    <ul className="attention" aria-label="Changed in the files">
      {since.map((c) => (
        <li key={`${c.change.id}|${c.picture.id}|${c.fact}`} data-kind="since">
          <span className="attention-mark" aria-hidden="true" />
          <span className="row-name">
            <Truncate
              text={`${pictures.length > 1 ? `${nameOf(c.picture)}: ` : ""}${factName(c.fact)} changed in the file since you edited it`}
            />
            <small className="truncate">
              File now: {textOf(c.now) || "none"}. Saving writes your edit over it.
            </small>
          </span>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => putBack(c.change, c.picture)}
          >
            Use the file's
          </button>
        </li>
      ))}
    </ul>
  );
};

/** One edit's row: what it changes, before and after, and its undo. */
const EditLine = (props: {
  readonly row: EditRow;
  readonly many: boolean;
  readonly onUndo: () => void;
}) => {
  const { row } = props;
  return (
    <li className="edit-row">
      <span className="edit-name">
        <span className="truncate">{row.name}</span>
        {props.many && (
          <small>
            {row.pictures.length} {row.pictures.length === 1 ? "picture" : "pictures"}
          </small>
        )}
      </span>
      <span className="edit-values">
        {row.was && <del className="truncate">{row.was}</del>}
        <ins className="truncate">{row.now}</ins>
      </span>
      <IconButton label={`Undo ${row.name.toLowerCase()} edit`} onClick={props.onUndo}>
        <span aria-hidden="true">↩</span>
      </IconButton>
    </li>
  );
};

/** Takes the pictures out of an edit: dropped when none of its pictures are left. */
const useUndo = () => {
  const [, store] = useStore((s) => s.changes);
  const drop = useDropChange();
  return (row: EditRow): void => {
    const left = without(row.change, row.pictures);
    if (left) store.replaceChange(left);
    else drop(row.change);
  };
};

/** The rows of the pictures' edits and suggestions, worked out once. */
export const useEditRows = (pictures: readonly Picture[]) => {
  const [changes] = useStore((s) => s.changes);
  const { verdicts } = useKept();
  return useMemo(() => editRowsOf(changes, pictures, verdicts), [changes, pictures, verdicts]);
};

/** Unsaved edits: a row an edit, each with its undo. */
export const EditRows = (props: { readonly rows: readonly EditRow[]; readonly many: boolean }) => {
  const undo = useUndo();
  return (
    <ul className="edits" aria-label="Unsaved edits">
      {props.rows.map((r) => (
        <EditLine key={r.change.id} row={r} many={props.many} onUndo={() => undo(r)} />
      ))}
    </ul>
  );
};

/**
 * Discard: takes the pictures out of every one of the rows' edits. One edit to one picture goes at
 * once, like its undo; more ask first, saying how many go, since they can't be brought back.
 */
export const DiscardEdits = (props: { readonly rows: readonly EditRow[] }) => {
  const undo = useUndo();
  const [asking, setAsking] = useState(false);
  const discard = (): void => {
    for (const r of props.rows) undo(r);
    setAsking(false);
  };
  const count = props.rows.length;
  const pictures = new Set(props.rows.flatMap((r) => r.pictures.map((p) => p.id))).size;
  return (
    <>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() => (count > 1 || pictures > 1 ? setAsking(true) : discard())}
      >
        Discard
      </button>
      {asking && (
        <Dialog label="Discard edits" className="discard-dialog" onClose={() => setAsking(false)}>
          <h2>Discard edits</h2>
          <p>
            {`${count} unsaved ${count === 1 ? "edit" : "edits"} to ${pictures} ${pictures === 1 ? "picture" : "pictures"} ${count === 1 ? "goes" : "go"}, and can't be brought back.`}
          </p>
          <div className="row-actions">
            <button type="button" className="btn btn--danger btn--sm" onClick={discard}>
              {count === 1 ? "Discard it" : `Discard ${count} edits`}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setAsking(false)}
            >
              Keep them
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
};

/** Suggestions: what each suggests and where it came from, with Accept and Dismiss. */
export const SuggestionRows = (props: {
  readonly rows: readonly EditRow[];
  readonly many: boolean;
}) => {
  const { accept } = useVerdicts();
  const undo = useUndo();
  return (
    <ul className="suggestions" aria-label="Suggestions">
      {props.rows.map((r) => (
        <li key={r.change.id} className="suggestion-row">
          <span className="attention-mark spark" aria-hidden="true">
            ✦
          </span>
          <span className="row-name">
            <Truncate text={`${r.name}: ${r.now}${props.many ? ` (${r.pictures.length})` : ""}`} />
            {r.change.reason && <small className="truncate">From {r.change.reason}</small>}
          </span>
          <span className="row-actions">
            <button type="button" className="btn btn--sm" onClick={() => accept(r.change)}>
              Accept
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => undo(r)}>
              Dismiss
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
};
