// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's first screen, laid out as the page is: its Top (title and summary, and the parts of
 * the page above its body), then its Body, each section a card holding its rows, in the order the
 * page shows them. A card's menu moves it up or down; a part every page of its type has is locked,
 * and hovering the lock says why. Nothing is ordered by hand otherwise: a list keeps the site's
 * order. "Add a section" ends the body with the rows this page takes.
 *
 * @module
 */

import {
  createElement,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { kindNamed, type Kind } from "@markurtz/content/kinds";
import {
  formOf,
  isDoor,
  landingOf,
  listedKinds,
  LISTS,
  pickedOf,
  picksOf,
  placesOf,
  rulesOf,
  spanOf,
} from "@markurtz/content/rows";
import { GALLERY, galleryKind } from "../../clients/kind.ts";

import { useDock } from "../kit/dock.ts";
import { Icon, type IconName } from "../kit/icons.tsx";
import { Card, Group, Lock, type MenuItem, Row as RowLine } from "../kit/parts.tsx";
import type { Edit, PageView, Row } from "../api.ts";
import {
  bodyPartsOf,
  ChecksContext,
  type MakeEdits,
  rowCardPartsOf,
  type SectionMetaProps,
  sectionPartsOf,
} from "../registry.ts";
import type { Screen } from "../state.ts";
import { rowWords, WORDS } from "../words.ts";
import { AddRow, choicesOf } from "./AddRow.tsx";
import { EntryList } from "./EntryList.tsx";
import { keep, removingKey } from "./kept.ts";
import { hasPictures, keepsPlace } from "./sections.ts";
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

/**
 * Whether a page's first screen lists entries (a list page, or Professional's lists), which take
 * the panel's whole width as a table at Full.
 */
export const listsEntries = (page: PageView): boolean => {
  const kind = kindOfPage(page);
  const form = kind ? formOf(kind) : "entry";
  return form === "list" || form === "lists";
};

/** The kinds whose entries a list page lists, which open on the entry's own screen. */
const LISTED: ReadonlySet<string> = new Set(Object.values(LISTS).map((l) => l.kind));

/**
 * Whether a page is an entry a list page lists, other than an album (whose first screen is its
 * pictures'): its own page opens on the same entry screen its row in the list does, then its body.
 */
export const isListedEntry = (page: PageView): boolean =>
  page.kind !== undefined && page.kind !== "album" && LISTED.has(page.kind);

/** Where the moved card is kept across the site's reload. */
const MOVED_KEY = "manage:moved";

/** How long a kept move waits for its page to draw again (ms). */
const MOVED_MS = 30_000;

/** Keeps where a card moved to, for its menu button to take the focus there. */
export const keepMoved = (address: string, at: number, now = Date.now()): void =>
  sessionStorage.setItem(MOVED_KEY, JSON.stringify({ address, at, now }));

/** No move kept: the list was left, or the card's focus is no longer wanted. */
export const dropMoved = (): void => sessionStorage.removeItem(MOVED_KEY);

/** Where a card of this page moved to, if one did a moment ago. */
export const takeMoved = (address: string, now = Date.now()): number | undefined => {
  const raw = sessionStorage.getItem(MOVED_KEY);
  if (raw === null) return undefined;
  let kept: unknown;
  try {
    kept = JSON.parse(raw);
  } catch {
    kept = undefined;
  }
  if (!isRecord(kept) || kept["address"] !== address) return undefined;
  const at = kept["at"];
  return typeof at === "number" && typeof kept["now"] === "number" && now - kept["now"] < MOVED_MS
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

/**
 * The places a run can move to by one step, up and down: the nearest place before it, and the
 * nearest after it (past the run below), as {@link placesOf} allows them.
 */
export const stepsOf = (
  places: readonly number[],
  n: number,
): { readonly up?: number; readonly down?: number } => {
  const up = places.findLast((p) => p < n);
  const down = places.find((p) => p > n);
  return { ...(up !== undefined && { up }), ...(down !== undefined && { down }) };
};

/**
 * The body's runs as the panel lists them: a section with the rows under it, or the rows before
 * the first section. Each holds the body places of its rows, the first a section's own.
 */
export const runsOfRows = (
  byBody: ReadonlyMap<number, Row>,
): { readonly at: number; readonly section: boolean; readonly rows: number[] }[] => {
  const runs: { at: number; section: boolean; rows: number[] }[] = [];
  for (const n of [...byBody.keys()].toSorted((a, b) => a - b)) {
    const section = byBody.get(n)?.kind === "section";
    const last = runs.at(-1);
    if (section || !last) runs.push({ at: n, section, rows: [n] });
    else last.rows.push(n);
  }
  return runs;
};

/** What a section's card holds: the first registered part's say, or its count of rows. */
const SectionMeta = (props: SectionMetaProps) => {
  const Meta = sectionPartsOf().find((p) => p.Meta)?.Meta;
  return Meta ? createElement(Meta, props) : props.fallback;
};

/** The icon of each kind of row. */
const ROW_ICONS: Readonly<Record<Row["kind"], IconName>> = {
  details: "heading",
  top: "image",
  facts: "info",
  pictures: "image",
  galleries: "folder",
  section: "heading",
  text: "text",
  note: "note",
  media: "image",
  place: "map",
  cards: "cards",
  gear: "gear",
  cook: "book",
};

/** Whether a check fails on the row (a held mark only warns, and isn't marked on the list). */
const useFails = (row: string): boolean =>
  useContext(ChecksContext).some((f) => f.row === row && !f.warn);

/** How many cards Home shows for a rule with no limit, as the site's Home page does. */
export const HOME_SHOWS = 3;

/** What a run of cards holds, in words: "3 talks, picked", "Every one of the projects". */
export const cardsWords = (data: unknown, home = false): string | undefined => {
  const value = isRecord(data) ? data["cards"] : undefined;
  if (typeof value === "string") {
    // Professional's lists are each of roles or of schools, which the kind has no nouns for.
    if (value === "experience")
      return STRUCTURE.every(
        isRecord(data) && isRecord(data["where"]) && data["where"]["school"] === true
          ? STRUCTURE.schools
          : STRUCTURE.roles,
      );
    let noun = value;
    try {
      noun = kindNamed(value).nouns?.noun ?? value;
    } catch {
      return value;
    }
    // A rule that shows only so many says so: "Up to 3 of the talks".
    const limit = isRecord(data) ? data["limit"] : undefined;
    // Home shows three of a rule with no limit; every other page shows every one.
    return typeof limit === "number"
      ? STRUCTURE.upTo(limit, noun)
      : home
        ? STRUCTURE.upTo(HOME_SHOWS, noun)
        : STRUCTURE.every(noun);
  }
  const picks = picksOf(data) ?? [];
  if (picks.length === 0) return undefined;
  const pages = picks.length === 1 ? STRUCTURE.page : STRUCTURE.pages;
  if (picks.every((p) => isDoor(p))) return STRUCTURE.picks(picks.length, pages);
  const group = pickedOf(picks[0] as string);
  const nouns = group ? kindNamed(group.kinds[0] as string).nouns : undefined;
  const noun =
    (picks.length === 1 ? (nouns?.one ?? nouns?.noun) : nouns?.noun) ?? group?.words ?? pages;
  return STRUCTURE.picks(picks.length, noun);
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A row of the first screen: its icon, its kind, and what it says or how many. */
const PageRow = ({
  row,
  data,
  home,
  focus,
  go,
  sub,
  here,
  label,
  children,
}: {
  /** What the row is called, in place of its kind's name. */
  readonly label?: string;
  /** The row open beside the list, at Full. */
  readonly here?: boolean;
  readonly row: Row;
  readonly data?: unknown;
  /** Whether the page is Home, which shows three cards where a rule sets no limit. */
  readonly home?: boolean;
  readonly focus: boolean;
  readonly go: (screen: Screen) => void;
  readonly sub?: boolean;
  /** What shows under the row: a list's entries. */
  readonly children?: ReactNode;
}) => {
  const words = rowWords(row);
  if (row.kind === "cards") words.detail = cardsWords(data, home) ?? words.detail;
  const failed = useFails(row.id);
  return (
    <li
      className={failed ? "row-item failed" : "row-item"}
      data-row={row.id}
      {...(here && { "data-open": "" })}
    >
      <RowLine
        icon={ROW_ICONS[row.kind]}
        label={label ?? words.name}
        preview={words.detail}
        marks={failed ? <span className="row-fails">{WORDS.checkFails}</span> : undefined}
        onOpen={() => go({ name: "row", row: row.id })}
        current={focus}
        failed={failed}
        {...(sub && { sub })}
      />
      {children}
    </li>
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
  /** The row open beside this list, at Full: marked as the one shown. */
  readonly open?: string;
  /** What Top shows above its rows, on a page whose details live elsewhere: a client gallery's. */
  readonly topFirst?: ReactNode;
  /** What sits between Top and Body: a client gallery's Links. */
  readonly between?: ReactNode;
  /** Leaves Details and Facts out of Top, for an entry whose form shows them above. */
  readonly formAbove?: boolean;
}

export const PageRows = ({
  page,
  cameFrom: stepped,
  go,
  save,
  saveBy,
  open,
  topFirst,
  between,
  formAbove,
}: PageRowsProps) => {
  // A card just moved takes the focus, not the row stepped back from before it moved.
  const cameFrom = takeMoved(page.address) === undefined ? stepped : undefined;
  const saveNow = savingBy(page, save, saveBy);
  const dock = useDock();
  const checks = useContext(ChecksContext);
  const fails = (id: string): boolean => checks.some((f) => f.row === id && !f.warn);
  const body = bodyOf(page);
  const kind = kindOfPage(page);
  const form = kind ? formOf(kind) : "entry";
  // The body's rows the panel lists, by their place in the body.
  const byBody = useMemo(
    () =>
      new Map(
        page.rows.flatMap((r) => {
          const n = bodyIndex(r.id);
          return n === undefined ? [] : [[n, r] as const];
        }),
      ),
    [page.rows],
  );
  const nameOf = (n: number): string => {
    const r = byBody.get(n);
    return r ? (r.kind === "section" ? r.text || rowWords(r).name : rowWords(r).name) : "";
  };
  // What a screen reader hears of the last move.
  const [said, setSaid] = useState("");
  const move = (n: number, to: number): void => {
    setSaid(to < n ? STRUCTURE.movedUp(nameOf(n)) : STRUCTURE.movedDown(nameOf(n)));
    saveNow((now) => {
      const edit = moveNow(body, n, to, bodyOf(now));
      if (edit) keepMoved(page.address, edit.moveTo as number);
      return edit && [edit];
    });
  };
  // The moved card's menu button takes the focus again where it lands: as the write answers, and
  // again once the site's reload after it draws the panel anew. The focus going on to another part
  // of the panel forgets it; the panel taken down for the reload (no part after it) keeps it.
  const cards = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = takeMoved(page.address);
    if (at === undefined) return;
    const to = cards.current?.querySelector<HTMLElement>(`[data-card="${at}"] .k-menu > button`);
    // Never from a field being typed in or a choice just made (a row open beside the list at
    // Full): those keep the focus.
    const root = to?.getRootNode() as Document | ShadowRoot | undefined;
    if (!root?.activeElement?.matches("input, textarea, select"))
      to?.focus({ preventScroll: true });
  }, [page]);

  // A recipe's ingredients and steps are a card of the body the recipe always has.
  const top = page.rows.filter(
    (r) =>
      bodyIndex(r.id) === undefined &&
      r.kind !== "pictures" &&
      r.kind !== "cook" &&
      !(formAbove && (r.kind === "details" || r.kind === "facts")),
  );
  const cooks = page.rows.filter((r) => r.kind === "cook");
  /** A row the page always has where it is, as a locked card: a list page's list, a recipe. */
  const lockedCard = (r: Row, data?: Record<string, unknown>) => (
    <div key={r.id} className="card-box" {...(r.id === open && { "data-open": "" })}>
      <Card
        title={
          r.kind === "cards"
            ? (cardsWords(data, page.address === "/") ?? rowWords(r).name)
            : rowWords(r).name
        }
        icon={ROW_ICONS[r.kind]}
        locked={STRUCTURE.locked(kind?.nouns?.one ?? STRUCTURE.page)}
        onOpen={() => go({ name: "row", row: r.id })}
        current={r.id === cameFrom}
        failed={fails(r.id)}
      >
        {rowCardPartsOf(r.kind).map(({ id, Part }) => (
          <Part key={id} page={page} row={r} go={go} />
        ))}
        {r.kind === "cards" && typeof data?.["cards"] === "string" ? (
          <EntryList
            kinds={listedKinds(String(data["cards"]))}
            where={data["where"] as Record<string, unknown>}
            go={go}
            onTable={() => go({ name: "row", row: r.id })}
            cameFrom={cameFrom}
          />
        ) : null}
      </Card>
    </div>
  );
  const after = page.rows.filter((r) => r.kind === "pictures");
  const row = (n: number, sub: boolean) => {
    // Every number a run holds is one of the body's rows the panel lists.
    const r = byBody.get(n) as Row;
    // Each list of Professional's sections shows its entries.
    const list = form === "lists" && r.kind === "cards";
    const data = body[n] as Record<string, unknown> | undefined;
    return (
      <PageRow
        home={page.address === "/"}
        key={r.id}
        row={r}
        data={data}
        focus={r.id === cameFrom}
        here={r.id === open}
        go={go}
        sub={sub}
      >
        {list && typeof data?.["cards"] === "string" ? (
          <EntryList
            kinds={listedKinds(String(data["cards"]))}
            where={data["where"] as Record<string, unknown>}
            go={go}
            onTable={() => go({ name: "row", row: r.id })}
            cameFrom={cameFrom}
          />
        ) : null}
      </PageRow>
    );
  };

  /** The page's art the site draws, which Top shows as a locked line. */
  const art = (
    <li className="row-item">
      <div className="k-row static">
        <Icon name="image" />
        <span className="k-row-label">{STRUCTURE.art}</span>
        <span className="k-row-preview">{STRUCTURE.artDrawn}</span>
        <span className="k-row-marks">
          <Lock why={STRUCTURE.artWhy} />
        </span>
      </div>
    </li>
  );

  return (
    <section className="page-rows" aria-label={WORDS.rows}>
      {top.length || topFirst ? (
        <Group label={STRUCTURE.top}>
          {topFirst}
          <ul className="rows" aria-label={STRUCTURE.top}>
            {/* Details, then the page's art (or its Layout and cover), then Facts, on every page. */}
            {top.map((r) => (
              <Fragment key={r.id}>
                <PageRow row={r} focus={r.id === cameFrom} here={r.id === open} go={go} />
                {r.kind === "details" && kind?.top === "art" ? art : null}
              </Fragment>
            ))}
            {top.some((r) => r.kind === "details") || kind?.top !== "art" ? null : art}
          </ul>
        </Group>
      ) : null}
      {between}
      {/* A page that takes no rows (a page of fixed parts) has no Body to show. */}
      {byBody.size ||
      cooks.length ||
      (kind && (choicesOf(kind).length > 0 || hasPictures(page))) ? (
        <Group label={STRUCTURE.body}>
          <div
            className="k-cards"
            ref={cards}
            onBlur={(e) => {
              // Its own menu, at its new place, taking the focus keeps it.
              const to = e.relatedTarget;
              const at = takeMoved(page.address);
              if (to instanceof Element && !to.closest(`[data-card="${at}"]`)) dropMoved();
            }}
          >
            {runsOfRows(byBody).map((run) => {
              const n = run.at;
              const rows = run.rows;
              if (!run.section) {
                // A list page's list comes first, as its own locked card.
                const first = byBody.get(n);
                const listed = form === "list" && n === 0 && first?.kind === "cards";
                const loose = listed ? rows.slice(1) : rows;
                return (
                  <Fragment key={`loose-${n}`}>
                    {listed && first ? lockedCard(first, body[0] as Record<string, unknown>) : null}
                    {loose.length ? (
                      <ul className="rows" aria-label={STRUCTURE.loose}>
                        {loose.map((i) => row(i, false))}
                      </ul>
                    ) : null}
                  </Fragment>
                );
              }
              const section = byBody.get(n);
              const rules = kind
                ? {
                    ...rulesOf(kind, body, n),
                    ...(section && keepsPlace(page) && { moves: false }),
                  }
                : { moves: false, removes: false };
              const { up, down } = rules.moves && kind ? stepsOf(placesOf(kind, body, n), n) : {};
              const name = nameOf(n);
              const menu: MenuItem[] = [
                ...(section
                  ? [
                      {
                        label: STRUCTURE.edit,
                        icon: "edit" as const,
                        onPick: () => go({ name: "row", row: section.id }),
                      },
                    ]
                  : []),
                ...(rules.moves
                  ? [
                      {
                        label: STRUCTURE.moveUp,
                        icon: "up" as const,
                        disabled: up === undefined,
                        onPick: () => up !== undefined && move(n, up),
                      },
                      {
                        label: STRUCTURE.moveDown,
                        icon: "down" as const,
                        disabled: down === undefined,
                        onPick: () => down !== undefined && move(n, down),
                      },
                    ]
                  : []),
                // Remove opens the section's screen with its Remove asked, which says what goes.
                ...(section && rules.removes
                  ? [
                      {
                        label: STRUCTURE.remove,
                        icon: "trash" as const,
                        onPick: () => {
                          keep(removingKey(page.address, section.id), true);
                          go({ name: "row", row: section.id });
                        },
                      },
                    ]
                  : []),
              ];
              return (
                <div
                  key={section?.id ?? n}
                  data-card={n}
                  className="card-box"
                  {...(section && section.id === open && { "data-open": "" })}
                >
                  <Card
                    title={name}
                    icon="heading"
                    meta={
                      <SectionMeta
                        page={page}
                        n={n}
                        go={go}
                        fallback={STRUCTURE.rowsIn(rows.length - 1)}
                      />
                    }
                    {...(!rules.moves && !rules.removes
                      ? { locked: STRUCTURE.locked(kind?.nouns?.one ?? STRUCTURE.page) }
                      : { menu })}
                    {...(section && {
                      onOpen: () => go({ name: "row", row: section.id }),
                      current: section.id === cameFrom,
                      failed: fails(section.id),
                    })}
                  >
                    {sectionPartsOf().map(({ id, Part }) => (
                      <Part key={id} page={page} n={n} go={go} />
                    ))}
                    {rows.length > 1 &&
                    !(dock !== "panel" && sectionPartsOf().some((p) => p.takes?.(page, n))) ? (
                      <ul className="rows" aria-label={name}>
                        {rows.slice(1).map((i) => row(i, true))}
                      </ul>
                    ) : null}
                  </Card>
                </div>
              );
            })}
          </div>
          {cooks.length ? <div className="k-cards">{cooks.map((r) => lockedCard(r))}</div> : null}
          {bodyPartsOf().map(({ id, Part }) => (
            <Part key={id} page={page} go={go} save={save} {...(saveBy && { saveBy })} />
          ))}
          {kind ? (
            <AddRow page={page} kind={kind} save={save} go={go} {...(saveBy && { saveBy })} />
          ) : null}
          <output className="said" aria-live="polite">
            {said}
          </output>
        </Group>
      ) : null}
      {after.length ? (
        <Group label={STRUCTURE.media}>
          <ul className="rows" aria-label={STRUCTURE.media}>
            {after.map((r) => (
              <PageRow
                home={page.address === "/"}
                key={r.id}
                row={r}
                focus={r.id === cameFrom}
                here={r.id === open}
                go={go}
                {...(kind?.name === "home" && { label: STRUCTURE.sitePictures })}
              />
            ))}
          </ul>
        </Group>
      ) : null}
    </section>
  );
};
