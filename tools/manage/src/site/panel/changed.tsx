// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Changes, grouped by page and then by what changed: each page a card (its title opens it), its
 * changes in groups (Pictures, Page, Photo files; the site's own under Site settings), each line
 * saying what changed in the panel's terms ("Words on 2 pictures", "Venue: MIT → Stanford"), each
 * with its Undo in view. A page a check holds back is marked, its hover saying what it needs; a
 * page's pictures say how many edits wait to be written into the originals. A page's tick says
 * whether Publish takes it.
 *
 * @module
 */

import type { ReactNode } from "react";
import type { FieldChange, FileChange, PageChanges } from "../changes.ts";
import type { ShownChanges } from "./api.ts";
import type { PageCheck } from "../publish.ts";
import type { Said, SaidKey } from "../said.ts";
import { Icon, type IconName } from "./kit/icons.tsx";
import { Hint } from "./kit/parts.tsx";
import { CHANGED_WORDS as W, LIVE_WORDS as L } from "./words.ts";

/** A group of a page's changes, as Changes shows them. */
export type Group = "pictures" | "page" | "files" | "settings";

/** The groups in the order a page shows them. */
export const GROUPS: readonly Group[] = ["pictures", "page", "files", "settings"];

const ICONS: Readonly<Record<Group, IconName>> = {
  pictures: "image",
  page: "text",
  files: "file",
  settings: "gear",
};

/** One line of Changes: what changed, in words, and what its Undo puts back. */
export interface Line {
  readonly key: string;
  readonly file: FileChange;
  /** A page.yaml field it undoes alone. */
  readonly field?: FieldChange;
  /** A part of some pictures, or a setting, it undoes alone. */
  readonly said?: SaidKey;
  readonly words: string;
  /** The pictures it touched, or the values as live has them and as they are here. */
  readonly detail?: string;
  /** What it is, short, for its Undo's name. */
  readonly name: string;
}

/** A file's name, from its path. */
const baseOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);

/** A page.yaml field's line. */
const fieldLine = (file: FileChange, f: FieldChange): Line => {
  const key = f.path[0] ?? "";
  const base = { key: `${file.file} ${f.path.join(".")}`, file, field: f, name: f.name };
  if (key === "covers" || key === "cover") return { ...base, words: W.cover[f.how] };
  // Gear came or went, and nothing else in the body: which, and where it sits.
  if (key === "body" && f.gear?.length)
    return {
      ...base,
      words: W.gear(
        f.gear.flatMap((g) => g.added),
        f.gear.flatMap((g) => g.removed),
      ),
      detail: [...new Set(f.gear.map((g) => g.where))].join(", "),
    };
  if (key === "layout") return { ...base, words: W.layout };
  if (key === "body" && f.rows) {
    const moved = W.sections(f.rows);
    return { ...base, words: moved ? `${f.name}: ${moved}` : W.field(f.name, f.how) };
  }
  const detail = W.moved(f.was, f.now);
  return { ...base, words: W.field(f.name, f.how), ...(detail ? { detail } : {}) };
};

/** A media record's or the settings' line. */
const saidLine = (file: FileChange, s: Said, i: number): Line => {
  const key = `${file.file} said ${i}`;
  switch (s.kind) {
    case "pictures":
      return {
        key,
        file,
        said: { kind: "pictures", how: s.how, ns: s.ns },
        words: W.pictures[s.how](s.ns.length),
        // Every picture that leaves the page is named, so none comes off the site unnoticed.
        detail: s.how === "removed" ? s.names.join(", ") : W.names(s.names),
        name: W.group.pictures,
      };
    case "aspect": {
      const words =
        s.aspect === "draft" && s.to === "draft"
          ? W.drafted(s.ns.length)
          : s.aspect === "draft" && s.to === "shown"
            ? W.undrafted(s.ns.length)
            : W.aspect[s.aspect](s.ns.length);
      const detail = s.aspect === "place" && s.to ? `→ ${s.to}` : W.names(s.names);
      return {
        key,
        file,
        said: { kind: "aspect", aspect: s.aspect, ns: s.ns },
        words,
        detail,
        name: words,
      };
    }
    case "list": {
      const words = W.list(s.path, s.added.length, s.removed.length);
      return {
        key,
        file,
        ...(s.path.length >= 2 ? { said: { kind: "setting" as const, path: s.path } } : {}),
        words,
        detail: W.listValues(s.path, s.added, s.removed),
        name: words,
      };
    }
    case "setting": {
      const words = W.setting(s.path);
      return {
        key,
        file,
        ...(s.path.length >= 2 ? { said: { kind: "setting" as const, path: s.path } } : {}),
        words,
        name: words,
      };
    }
    default:
      return { key, file, words: W.record, name: W.record };
  }
};

/** A file's lines: its fields, what its record or the settings say, or the file as a whole. */
const fileLines = (file: FileChange): Line[] => {
  if (file.fields?.length) return file.fields.map((f) => fieldLine(file, f));
  if (file.said?.length) return file.said.map((s, i) => saidLine(file, s, i));
  const name = baseOf(file.file);
  const words =
    name === "page.yaml"
      ? file.how === "added"
        ? W.newPage
        : file.how === "removed"
          ? W.gonePage
          : W.field(L.changes, "changed")
      : W.file(name, file.how);
  return [{ key: file.file, file, words, name: words }];
};

/** The group a file's lines go in. */
const groupOf = (page: PageChanges, file: FileChange): Group =>
  page.folder === undefined ? "settings" : baseOf(file.file) === "media.yaml" ? "pictures" : "page";

/** A page's changes in their groups, in order, each group's lines in the order they came. */
export const linesOf = (page: PageChanges): { group: Group; lines: Line[] }[] => {
  const by = new Map<Group, Line[]>();
  for (const file of page.files) {
    const group = groupOf(page, file);
    by.set(group, [...(by.get(group) ?? []), ...fileLines(file)]);
  }
  return GROUPS.flatMap((group) => (by.has(group) ? [{ group, lines: by.get(group) ?? [] }] : []));
};

/**
 * How many edits wait in a page's pictures to be written into the originals, as the tool keeps
 * them: the same whether or not this tab has opened the page's workspace.
 */
export const heldOn = (page: ShownChanges): number => page.held ?? 0;

/**
 * How many changes a page has, as its card counts them: one for each line, and one for its
 * edits waiting to be written into the originals, however many.
 */
export const linesIn = (page: ShownChanges): number =>
  linesOf(page).reduce((n, g) => n + g.lines.length, 0) + (heldOn(page) ? 1 : 0);

/** The id of the word that says why a part's tick can't be taken off. */
const tiedId = (page: PageChanges): string =>
  `ch-tied-${page.folder ?? "settings"}`.replaceAll("/", "-");

/** Whether a page is new here: live has never had its page.yaml. */
export const isNewPage = (page: PageChanges): boolean =>
  page.folder !== undefined &&
  page.folder !== "" &&
  page.files.some((f) => f.file === `${page.folder}/page.yaml` && f.how === "added");

/** Whether Publish takes a page, and whether that can be changed here. */
export interface Choosing {
  readonly chosen: boolean;
  /** The page going that needs it, by its name: it goes whatever is ticked. */
  readonly needed?: string | undefined;
  /** Why it stays here whatever is ticked: a draft with facts still to confirm. */
  readonly waits?: string | undefined;
  /** Whether it waits on another page (a draft it needs), not on itself: said beside it. */
  readonly dependent?: boolean | undefined;
  readonly onChoose: (chosen: boolean) => void;
}

/** A page's card in Changes. */
export const PageCard = ({
  page,
  name,
  title,
  checks,
  busy,
  choosing,
  onOpen,
  onOpenPictures,
  onUndo,
  onDelete,
  children,
}: {
  readonly page: ShownChanges;
  /** Its name, and whether Publish brings it in or takes it away. */
  readonly name: ReactNode;
  /** The same name as plain words, for the buttons' names. */
  readonly title: string;
  /** The checks that hold it back. */
  readonly checks: readonly PageCheck[];
  readonly busy: boolean;
  /** Its tick for Publish, when Publish can take pages one at a time. */
  readonly choosing?: Choosing | undefined;
  readonly onOpen: (() => void) | undefined;
  /** Opens its pictures, where the edits waiting for the originals are written or dropped. */
  readonly onOpenPictures?: (() => void) | undefined;
  readonly onUndo: (from: HTMLButtonElement, line: Line) => void;
  /** A new page, one live never had, is taken away as a whole, never a file at a time. */
  readonly onDelete?: (from: HTMLButtonElement) => void;
  /** What follows the card's lines: a question about it. */
  readonly children?: ReactNode;
}) => {
  const groups = linesOf(page);
  const fresh = onDelete !== undefined && isNewPage(page);
  const held = heldOn(page);
  const count = linesIn(page);
  const blocked = checks.length ? checks.map((c) => c.message).join("; ") : undefined;
  return (
    <section className="ch-page" aria-label={title}>
      <header className="ch-head">
        {choosing ? (
          <input
            type="checkbox"
            className="ch-choose"
            checked={choosing.chosen}
            disabled={busy || choosing.waits !== undefined}
            // A box that can't be unticked says why it waits, not what unticking it would do.
            title={
              choosing.waits ??
              (choosing.needed === undefined ? undefined : L.neededBy(choosing.needed))
            }
            aria-label={L.chooseOf(title)}
            aria-describedby={
              choosing.dependent || (choosing.needed !== undefined && choosing.waits === undefined)
                ? tiedId(page)
                : undefined
            }
            onChange={(e) => choosing.onChoose(e.currentTarget.checked)}
          />
        ) : null}
        <h3 title={title}>
          {onOpen ? (
            <button type="button" className="ch-open" onClick={onOpen}>
              {name}
            </button>
          ) : (
            name
          )}
        </h3>
        {blocked ? (
          <Hint text={W.blocked(blocked)} className="ch-blocked">
            <Icon name="alert" />
          </Hint>
        ) : null}
        {choosing?.waits && !choosing.dependent && onOpen ? (
          <button type="button" className="ch-undo" title={choosing.waits} onClick={onOpen}>
            {L.fillIn}
          </button>
        ) : null}
        {choosing?.waits && choosing.dependent ? (
          <small className="ch-tied" id={tiedId(page)}>
            {choosing.waits}
          </small>
        ) : choosing?.needed === undefined ? null : (
          <small className="ch-tied" id={tiedId(page)}>
            {L.goesWith(choosing.needed)}
          </small>
        )}
        <span className="ch-count">{W.count(count)}</span>
      </header>
      <ul className="ch-parts">
        {groups.map(({ group, lines }) => (
          <li key={group} className="ch-part">
            <Icon name={ICONS[group]} />
            <span className="ch-part-name">{W.group[group]}</span>
            <ul className="ch-lines">
              {lines.map((line) => (
                <li key={line.key} className="ch-line">
                  <span className="ch-words">
                    {line.words}
                    {line.detail ? <small className="ch-detail">{line.detail}</small> : null}
                  </span>
                  {fresh ? null : (
                    <button
                      type="button"
                      className="ch-undo"
                      // Kept in reach while an undo runs, so focus and the next key stay here.
                      aria-disabled={busy || undefined}
                      data-undo=""
                      aria-label={L.undoOf(line.name, title)}
                      onClick={(e) => (busy ? undefined : onUndo(e.currentTarget, line))}
                    >
                      {L.undo}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
        {held ? (
          <li className="ch-part">
            <Icon name={ICONS.files} />
            <span className="ch-part-name">{W.group.files}</span>
            <ul className="ch-lines">
              <li className="ch-line">
                <span className="ch-words">{W.originals(held)}</span>
                <Hint text={W.originalsHow}>
                  <Icon name="info" />
                </Hint>
                {onOpenPictures ? (
                  <button
                    type="button"
                    className="ch-undo"
                    aria-disabled={busy || undefined}
                    aria-label={W.openPicturesOf(title)}
                    onClick={busy ? undefined : onOpenPictures}
                  >
                    {W.openPictures}
                  </button>
                ) : null}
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
            aria-disabled={busy || undefined}
            aria-label={L.deleteNewOf(title)}
            onClick={(e) => (busy ? undefined : onDelete?.(e.currentTarget))}
          >
            {L.deleteNew}
          </button>
        </div>
      ) : null}
      {children}
    </section>
  );
};
