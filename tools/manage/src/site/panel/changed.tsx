// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Changes, grouped by page and then by part: each page a card (its title opens it), each part of
 * it a row (Top, Body, Pictures, Page settings, Files) saying what changed, with Undo. A page a
 * check holds back is marked, its hover saying what it needs; a page's pictures say how many
 * edits wait to be written into the originals.
 *
 * @module
 */

import type { ReactNode } from "react";
import type { FieldChange, FileChange, PageChanges } from "../changes.ts";
import type { PageCheck } from "../publish.ts";
import { Icon, type IconName } from "./kit/icons.tsx";
import { albumOf, heldFor } from "./pictures/model.ts";
import { CHANGED_WORDS as W, LIVE_WORDS as L } from "./words.ts";

/** A part of a page, as Changes groups its changes. */
export type Part = "top" | "body" | "pictures" | "settings" | "files";

/** The parts in the order a page shows them. */
export const PARTS: readonly Part[] = ["top", "body", "pictures", "settings", "files"];

const ICONS: Readonly<Record<Part, IconName>> = {
  top: "heading",
  body: "text",
  pictures: "image",
  settings: "gear",
  files: "file",
};

/** The page.yaml keys of a page's top: its title, summary, layout and covers. */
const TOP = new Set(["title", "summary", "top", "cover", "covers", "layout"]);

/** The part a change belongs to: page.yaml's by its key, media.yaml's pictures, else files. */
export const partOf = (file: string, field?: FieldChange): Part => {
  const name = file.slice(file.lastIndexOf("/") + 1);
  if (name === "media.yaml") return "pictures";
  if (name !== "page.yaml") return "files";
  if (!field) return "settings";
  const key = field.path[0] ?? "";
  if (TOP.has(key)) return "top";
  if (key === "body") return "body";
  return "settings";
};

/** One change in a part: a field of page.yaml, or a whole file. */
export interface Changed {
  readonly file: FileChange;
  readonly field?: FieldChange;
  readonly words: string;
}

/** A page's changes in its parts, in order, each part's changes in the order they came. */
export const partsOf = (
  page: PageChanges,
  words: (f: FieldChange) => string,
): { part: Part; changes: Changed[] }[] => {
  const by = new Map<Part, Changed[]>();
  for (const file of page.files) {
    const items: Changed[] = file.fields?.length
      ? file.fields.map((field) => ({ file, field, words: words(field) }))
      : [{ file, words: `${file.file.split("/").at(-1) as string} ${L[file.how]}` }];
    for (const c of items) {
      const part = partOf(file.file, c.field);
      by.set(part, [...(by.get(part) ?? []), c]);
    }
  }
  return PARTS.flatMap((part) => (by.has(part) ? [{ part, changes: by.get(part) ?? [] }] : []));
};

/** Whether a page is new here: live has never had its page.yaml. */
export const isNewPage = (page: PageChanges): boolean =>
  page.folder !== undefined &&
  page.folder !== "" &&
  page.files.some((f) => f.file === `${page.folder}/page.yaml` && f.how === "added");

/** A page's card in Changes. */
export const PageCard = ({
  page,
  name,
  title,
  checks,
  fieldWords,
  busy,
  onOpen,
  onUndo,
  onDelete,
  children,
}: {
  readonly page: PageChanges;
  /** Its name, and whether Publish brings it in or takes it away. */
  readonly name: ReactNode;
  /** The same name as plain words, for the buttons' names. */
  readonly title: string;
  /** The checks that hold it back. */
  readonly checks: readonly PageCheck[];
  readonly fieldWords: (f: FieldChange) => string;
  readonly busy: boolean;
  readonly onOpen: (() => void) | undefined;
  readonly onUndo: (from: HTMLButtonElement, file: FileChange, field?: FieldChange) => void;
  /** A new page, one live never had, is taken away as a whole, never a file at a time. */
  readonly onDelete?: (from: HTMLButtonElement) => void;
  /** What follows the card's lines: a question about it. */
  readonly children?: ReactNode;
}) => {
  const parts = partsOf(page, fieldWords);
  const fresh = onDelete !== undefined && isNewPage(page);
  const held = page.folder === undefined ? [] : heldFor(albumOf(page.folder));
  const count = parts.reduce((n, p) => n + p.changes.length, 0) + held.length;
  const blocked = checks.length ? checks.map((c) => c.message).join("; ") : undefined;
  return (
    <section className="ch-page" aria-label={title}>
      <header className="ch-head">
        <h3>
          {onOpen ? (
            <button type="button" className="ch-open" onClick={onOpen}>
              {name}
            </button>
          ) : (
            name
          )}
        </h3>
        {blocked ? (
          <span className="ch-blocked" title={blocked}>
            <Icon name="alert" />
            <span className="vh">{W.blocked(blocked)}</span>
          </span>
        ) : null}
        <span className="ch-count">{W.count(count)}</span>
      </header>
      <ul className="ch-parts">
        {parts.map(({ part, changes }) => (
          <li key={part} className="ch-part">
            <Icon name={ICONS[part]} />
            <span className="ch-part-name">{W.part[part]}</span>
            <ul className="ch-lines">
              {changes.map((c) => (
                <li key={`${c.file.file} ${c.field?.path.join(".") ?? ""}`} className="ch-line">
                  <span className="ch-words">{c.words}</span>
                  {fresh ? null : (
                    <button
                      type="button"
                      className="ch-undo"
                      disabled={busy}
                      data-undo=""
                      title={L.undo}
                      aria-label={L.undoOf(
                        c.field?.name ?? (c.file.file.split("/").at(-1) as string),
                        title,
                      )}
                      onClick={(e) => onUndo(e.currentTarget, c.file, c.field)}
                    >
                      <Icon name="undo" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
        {held.length ? (
          <li className="ch-part">
            <Icon name={ICONS.pictures} />
            <span className="ch-part-name">{W.part.pictures}</span>
            <ul className="ch-lines">
              <li className="ch-line" title={W.originalsHow}>
                <span className="ch-words">{W.originals(held.length)}</span>
              </li>
            </ul>
          </li>
        ) : null}
      </ul>
      {fresh ? (
        <div className="live-actions">
          <button
            type="button"
            className="action"
            data-danger=""
            data-undo=""
            data-delete={page.folder}
            disabled={busy}
            aria-label={L.deleteNewOf(title)}
            onClick={(e) => onDelete?.(e.currentTarget)}
          >
            {L.deleteNew}
          </button>
        </div>
      ) : null}
      {children}
    </section>
  );
};
