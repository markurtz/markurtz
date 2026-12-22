// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { ReactNode } from "react";
import { useFold } from "../store/store.ts";

/**
 * A part of a column that folds, remembered between launches by its key: a heading that opens and
 * closes it, an optional count or summary beside the heading, and anything else the heading needs
 * (such as an Edit button).
 *
 * @param id The key it is remembered by, such as `album.folders` or `panel.place`.
 */
export const Section = (props: {
  readonly id: string;
  readonly title: string;
  /** A short summary beside the heading, shown open or folded, such as a count. */
  readonly summary?: ReactNode;
  /** More at the heading's end, such as a button. */
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
}) => {
  const [open, setOpen] = useFold(props.id);
  const body = `fold-${props.id.replaceAll(/[^a-z0-9-]/gi, "-")}`;
  return (
    <section className="fold" data-open={open || undefined}>
      <header>
        <button
          type="button"
          className="fold-toggle"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen()}
        >
          <span className="fold-chevron" aria-hidden="true" />
          <h2>{props.title}</h2>
          {props.summary !== undefined && <span className="fold-summary">{props.summary}</span>}
        </button>
        {props.actions}
      </header>
      <div id={body} className="fold-body" hidden={!open}>
        {props.children}
      </div>
    </section>
  );
};
