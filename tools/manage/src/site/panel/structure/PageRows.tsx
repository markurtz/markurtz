// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's list, as its first screen shows it: Details and the page's other parts, then its body
 * in order, each row under the section it sits in, then Pictures. A row that may move has a grip
 * (drag it, or pick it up with Space and carry it with the arrow keys); a section moves with the
 * rows under it. "+ Add a row" ends the list with the rows this page takes. On a list page, its
 * list of entries shows under its row, in the site's order.
 *
 * @module
 */

import {
  type FocusEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { kindNamed, type Kind } from "@markurtz/content/kinds";
import {
  formOf,
  isDoor,
  landingOf,
  listedKinds,
  pickedOf,
  picksOf,
  placesOf,
  rulesOf,
  spanOf,
} from "@markurtz/content/rows";
import { GALLERY, galleryKind } from "../../clients/kind.ts";
import { Icon } from "../icon.tsx";
import type { Edit, PageView, Row } from "../api.ts";
import { ChecksContext, type MakeEdits } from "../registry.ts";
import type { Screen } from "../state.ts";
import { rowWords, WORDS } from "../words.ts";
import { AddRow } from "./AddRow.tsx";
import { EntryList } from "./EntryList.tsx";
import { Said, useSortable } from "./sortable.tsx";
import { STRUCTURE } from "./words.ts";

/** The n of a body row's id (`body.<n>`), or undefined for any other row. */
export const bodyIndex = (id: string): number | undefined => {
  const n = /^body\.(\d+)$/.exec(id)?.[1];
  return n === undefined ? undefined : Number(n);
};

/** A page's body, as its document holds it. */
export const bodyOf = (page: PageView): readonly unknown[] => {
  const body = page.doc?.["body"];
  return Array.isArray(body) ? body : [];
};

/**
 * A page's kind: the tool names only kinds the registry has, and a client gallery, which lies
 * outside the site; none for a folder no kind holds.
 */
export const kindOfPage = (page: PageView): Kind | undefined =>
  page.kind === GALLERY
    ? galleryKind(page.doc?.["flow"] === "written" ? "written" : "time")
    : page.kind
      ? kindNamed(page.kind)
      : undefined;

/** Where the moved row's grip is kept across the site's reload. */
const GRIP_KEY = "manage:grip";

/** How long a kept grip waits for its page to draw again (ms). */
const GRIP_MS = 30_000;

/** Keeps where a row moved to, for its grip to take the focus there. */
export const keepGrip = (address: string, at: number, now = Date.now()): void =>
  sessionStorage.setItem(GRIP_KEY, JSON.stringify({ address, at, now }));

/** No grip kept: the list was left, or the row's focus is no longer wanted. */
export const dropGrip = (): void => sessionStorage.removeItem(GRIP_KEY);

/** Where a row of this page moved to, if one did a moment ago. */
export const takeGrip = (address: string, now = Date.now()): number | undefined => {
  const raw = sessionStorage.getItem(GRIP_KEY);
  if (raw === null) return undefined;
  let kept: unknown;
  try {
    kept = JSON.parse(raw);
  } catch {
    kept = undefined;
  }
  if (!isRecord(kept) || kept["address"] !== address) return undefined;
  const at = kept["at"];
  return typeof at === "number" && typeof kept["now"] === "number" && now - kept["now"] < GRIP_MS
    ? at
    : undefined;
};

/** The edit that moves body row `n` (with a section's rows) to a place. */
export const moveEdit = (body: readonly unknown[], n: number, to: number): Edit => ({
  path: ["body", n],
  count: spanOf(body, n),
  moveTo: landingOf(body, n, to),
});

/** Writes edits made from the page as the writes before left it, or else from the page shown. */
export const savingBy =
  (
    page: PageView,
    save: (edits: readonly Edit[]) => void,
    saveBy: ((make: MakeEdits) => void) | undefined,
  ) =>
  (make: MakeEdits): void => {
    if (saveBy) {
      saveBy(make);
      return;
    }
    const edits = make(page);
    if (edits?.length) save(edits);
  };

/** Whether two rows (or bodies) say the same. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Where row `n` of the body shown is in the body now (after writes the panel hadn't drawn yet):
 * the same row, the one nearest its old place; none when it's gone.
 */
export const rowNow = (
  shown: readonly unknown[],
  n: number,
  now: readonly unknown[],
): number | undefined => {
  let best: number | undefined;
  now.forEach((r, i) => {
    if (same(r, shown[n]) && (best === undefined || Math.abs(i - n) < Math.abs(best - n))) best = i;
  });
  return best;
};

/**
 * The move of row `n` to place `to`, both as the body shown has them, made against the body now:
 * the same row, before the same row (or last); none when either is gone, or it moves nowhere.
 */
export const moveNow = (
  shown: readonly unknown[],
  n: number,
  to: number,
  now: readonly unknown[],
): Edit | undefined => {
  if (same(shown, now)) return moveEdit(now, n, to);
  const from = rowNow(shown, n, now);
  const at = to >= shown.length ? now.length : rowNow(shown, to, now);
  if (from === undefined || at === undefined || at === from || at === from + spanOf(now, from))
    return undefined;
  return moveEdit(now, from, at);
};

/** Six dots: what to hold to drag a row. */
const Grip = () => (
  <svg className="grip-dots" viewBox="0 0 8 14" aria-hidden="true">
    {[2, 7, 12].flatMap((y) => [
      <circle key={`a${y}`} cx="2" cy={y} r="1.2" />,
      <circle key={`b${y}`} cx="6" cy={y} r="1.2" />,
    ])}
  </svg>
);

/** A row's button: it steps to the row's screen; the one stepped back from takes the focus. */
const RowButton = ({
  row,
  focus,
  onClick,
  onKeyDown,
  children,
}: {
  /** The row's id: one a check fails on is marked amber. */
  readonly row: string;
  readonly focus: boolean;
  readonly onClick: () => void;
  readonly onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  readonly children: ReactNode;
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const failed = useFails(row);
  useLayoutEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <button
      type="button"
      className="row"
      ref={ref}
      onClick={onClick}
      onKeyDown={onKeyDown}
      {...(failed ? { "data-failed": "" } : {})}
    >
      {children}
    </button>
  );
};

/** Whether a check fails on the row (a held mark only warns, and isn't marked on the list). */
const useFails = (row: string): boolean =>
  useContext(ChecksContext).some((f) => f.row === row && !f.warn);

/** What a run of cards holds, in words: "3 talks, picked", "Every one of the projects". */
export const cardsWords = (data: unknown): string | undefined => {
  const value = isRecord(data) ? data["cards"] : undefined;
  if (typeof value === "string") {
    // Professional's lists are each of roles or of schools, which the kind has no nouns for.
    if (value === "experience")
      return STRUCTURE.every(
        isRecord(data) && isRecord(data["where"]) && data["where"]["school"] === true
          ? STRUCTURE.schools
          : STRUCTURE.roles,
      );
    try {
      return STRUCTURE.every(kindNamed(value).nouns?.noun ?? value);
    } catch {
      return value;
    }
  }
  const picks = picksOf(data) ?? [];
  if (picks.length === 0) return undefined;
  if (picks.every((p) => isDoor(p))) return STRUCTURE.picks(picks.length, STRUCTURE.pages);
  const group = pickedOf(picks[0] as string);
  const nouns = group ? kindNamed(group.kinds[0] as string).nouns : undefined;
  const noun =
    (picks.length === 1 ? (nouns?.one ?? nouns?.noun) : nouns?.noun) ??
    group?.words ??
    STRUCTURE.pages;
  return STRUCTURE.picks(picks.length, noun);
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** What a row says in the list: its kind, then what it says or how many. */
const RowText = ({ row, data }: { readonly row: Row; readonly data?: unknown }) => {
  const words = rowWords(row);
  if (row.kind === "cards") words.detail = cardsWords(data) ?? words.detail;
  return (
    <>
      <span className="row-name">{words.name}</span>
      {useFails(row.id) ? <span className="row-fails">{WORDS.checkFails}</span> : null}
      {words.detail ? <span className="row-detail">{words.detail}</span> : <span />}
      <Icon name="arrow-right" />
    </>
  );
};

export interface PageRowsProps {
  readonly page: PageView;
  /** The row stepped back from, whose button takes the focus. */
  readonly cameFrom: string | undefined;
  readonly go: (screen: Screen) => void;
  readonly save: (edits: readonly Edit[]) => void;
  /** Writes edits made from the page as the writes before them left it (see EditorProps). */
  readonly saveBy?: (make: MakeEdits) => void;
}

export const PageRows = ({ page, cameFrom, go, save, saveBy }: PageRowsProps) => {
  const saveNow = savingBy(page, save, saveBy);
  const body = bodyOf(page);
  const kind = kindOfPage(page);
  const form = kind ? formOf(kind) : "entry";
  // The body's rows the panel lists, in body order, each with its place in the body.
  const listed = useMemo(
    () =>
      page.rows.flatMap((r) => {
        const n = bodyIndex(r.id);
        return n === undefined ? [] : [{ row: r, n }];
      }),
    [page.rows],
  );
  const byBody = (n: number): Row | undefined => listed.find((l) => l.n === n)?.row;
  const nameOf = (n: number): string => {
    const r = byBody(n);
    return r ? (r.kind === "section" ? r.text || rowWords(r).name : rowWords(r).name) : "";
  };
  const sort = useSortable({
    count: body.length,
    placesOf: (n) => (kind ? placesOf(kind, body, n) : []),
    nameOf,
    onMove: (n, to) =>
      saveNow((now) => {
        const edit = moveNow(body, n, to, bodyOf(now));
        if (edit) keepGrip(page.address, edit.moveTo as number);
        return edit && [edit];
      }),
  });
  // The moved row's grip takes the focus again where it lands: as the write answers, and again
  // once the site's reload after it draws the panel anew. The focus going on to another part of
  // the page forgets it; the panel taken down for the reload (no part after it) keeps it.
  const rowList = useRef<HTMLUListElement>(null);
  const grip = (n: number) => {
    const props = sort.gripProps(n);
    return Object.assign({}, props, {
      onBlur: (e: FocusEvent<HTMLButtonElement>): void => {
        // Its own grip, at its new place, taking the focus keeps it.
        const to = e.relatedTarget;
        if (to instanceof Element && !to.hasAttribute("data-grip")) dropGrip();
        props.onBlur();
      },
    });
  };
  useEffect(() => {
    const at = takeGrip(page.address);
    if (at === undefined) return;
    rowList.current
      ?.querySelector<HTMLElement>(`[data-grip="${at}"]`)
      ?.focus({ preventScroll: true });
  }, [page]);

  const before = page.rows.filter((r) => bodyIndex(r.id) === undefined && r.kind !== "pictures");
  const after = page.rows.filter((r) => r.kind === "pictures");
  const plain = (r: Row) => (
    <li key={r.id} className="row-item">
      <div className="row-line">
        <span className="grip-space" />
        <RowButton
          row={r.id}
          focus={r.id === cameFrom}
          onClick={() => go({ name: "row", row: r.id })}
        >
          <RowText row={r} />
        </RowButton>
      </div>
    </li>
  );

  return (
    <>
      <ul className="rows" aria-label={WORDS.rows} ref={rowList}>
        {before.map(plain)}
        {listed.map(({ row, n }) => {
          const moves = kind !== undefined && rulesOf(kind, body, n).moves;
          // A list page's list, and each list of Professional's sections, shows its entries.
          const list = ((form === "list" && n === 0) || form === "lists") && row.kind === "cards";
          const name = nameOf(n);
          return (
            <li
              key={row.id}
              ref={sort.rowRef(n)}
              className={row.under ? "row-item under" : "row-item"}
              data-lifted={sort.lifted === n || undefined}
              data-drop={sort.line === n || undefined}
            >
              <div className="row-line">
                {moves ? (
                  <button
                    type="button"
                    className="grip"
                    aria-label={STRUCTURE.move(name)}
                    aria-describedby="manage-move-help"
                    data-grip={n}
                    {...grip(n)}
                  >
                    <Grip />
                  </button>
                ) : (
                  <span className="grip-space" />
                )}
                <RowButton
                  row={row.id}
                  focus={row.id === cameFrom}
                  onClick={() => go({ name: "row", row: row.id })}
                  {...(moves && { onKeyDown: sort.rowKeys(n) })}
                >
                  <RowText row={row} data={body[n]} />
                </RowButton>
              </div>
              {list && typeof (body[n] as Record<string, unknown>)["cards"] === "string" ? (
                <EntryList
                  kinds={listedKinds(String((body[n] as Record<string, unknown>)["cards"]))}
                  where={(body[n] as Record<string, unknown>)["where"] as Record<string, unknown>}
                  go={go}
                  onTable={() => go({ name: "row", row: row.id })}
                />
              ) : null}
            </li>
          );
        })}
        {sort.line === body.length ? <li className="row-item drop-end" aria-hidden="true" /> : null}
        {after.map(plain)}
      </ul>
      <p className="said-help" id="manage-move-help">
        {STRUCTURE.moveHelp}
      </p>
      <Said words={sort.said} />
      {kind ? <AddRow page={page} kind={kind} save={save} go={go} /> : null}
    </>
  );
};
