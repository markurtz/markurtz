// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A list page's list, inside its locked card: every entry of its kind, in the site's order (pinned
 * first, then newest), laid out for the panel's width. Panel: one row per entry. Wide: a table.
 * Full: the table, with the open entry's form beside it. Search, a filter and a sort over the list
 * change only what the panel shows; New makes an entry of the list's kind. Nothing is ordered by
 * hand.
 *
 * An entry with a page of its own is a link the site goes to (the panel follows); a card-only entry
 * opens its own screen. At Full, where the site is out of sight, a click opens either beside the
 * table.
 *
 * @module
 */

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Kind, kindNamed } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { siteWithOrgs } from "../fields/orgs.ts";
import { readSettings } from "../api.ts";
import type { FieldSpec } from "../fields/spec.ts";
import { TypingContext } from "../fields/typed.tsx";
import { useDock } from "../kit/dock.ts";
import { Icon } from "../kit/icons.tsx";
import { Row } from "../kit/parts.tsx";
import { NEW_TITLE_KEY, newScreen } from "../life/parts.tsx";
import { ONE } from "../life/words.ts";
import { ChangedContext } from "../registry.ts";
import type { Screen } from "../state.ts";
import { type Entries, type Entry, readEntries } from "./api.ts";
import { ENTRY } from "./entry-words.ts";
import { EntryForm } from "./EntryScreen.tsx";
import { useKept } from "./kept.ts";
import { columnsOf, EntryTable, labelWords, StateMark, yearsOf } from "./Table.tsx";
import { STRUCTURE } from "./words.ts";

/** A kind by its name, or none for a name the registry doesn't have. */
const kindOrNone = (name: string): Kind | undefined => {
  try {
    return kindNamed(name);
  } catch {
    return undefined;
  }
};

/** What a list is called, for a screen reader: its kinds' own words ("Blog posts"), not their ids. */
export const listLabel = (kinds: readonly string[]): string =>
  [...new Set(kinds.map((k) => kindOrNone(k)?.nouns?.label ?? k))].join(", ");

/** The screen of a card-only entry's details, by its folder. */
export const entryRow = (folder: string): string => `entry:${folder}`;

/** The folder an entry's screen is for, if a row id names one. */
export const entryOf = (row: string): string | undefined =>
  row.startsWith("entry:") ? row.slice("entry:".length) : undefined;

/** The entries of some kinds, read when shown and on coming back to the window. */
export const useEntries = (kinds: readonly string[], where?: Readonly<Record<string, unknown>>) => {
  const [entries, setEntries] = useState<Entries>();
  const [failed, setFailed] = useState<string>();
  // What is asked for, as one string: the read is asked again only when it changes.
  const key = JSON.stringify([kinds, where ?? {}]);
  // A write anywhere in the panel may change an entry's line: the list is read again after it.
  const changed = useContext(ChangedContext);
  // The newest ask: an answer to an older one (a slower read, a list since left) is dropped.
  const asked = useRef(0);
  const read = useCallback(async (): Promise<void> => {
    const [k, w] = JSON.parse(key) as [string[], Record<string, unknown>];
    // No kind to list (a run of doors, cards no page has any more): nothing to ask for.
    if (k.length === 0) return;
    asked.current += 1;
    const mine = asked.current;
    try {
      const got = await readEntries(k, w);
      if (mine !== asked.current) return;
      setEntries(got);
      setFailed(undefined);
    } catch (e) {
      if (mine === asked.current) setFailed(e instanceof Error ? e.message : String(e));
    }
  }, [key]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- an outside system, read once per list
    void read();
    // Another window, VS Code or a merged change may change them: read again on coming back.
    const back = (): void => void read();
    globalThis.addEventListener("focus", back);
    return () => {
      globalThis.removeEventListener("focus", back);
      // Left, or asked for another list: whatever is still on its way is dropped.
      asked.current += 1;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again as content changes
  }, [read, changed]);
  return { entries, failed, read, setEntries };
};

/** The settings, for a kind's labels and their words; none until read. */
export const useSite = (): Site | undefined => {
  const [site, setSite] = useState<Site>();
  useEffect(() => {
    let live = true;
    void readSettings()
      .then((s) => siteWithOrgs(s.raw))
      .then((s) => live && setSite(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return site;
};

/** Marks beside an entry's title: how it stands, Draft, pinned. */
export const Marks = ({ entry }: { readonly entry: Entry }) => (
  <>
    <StateMark entry={entry} />
    {entry.draft ? <span className="tag draft">{STRUCTURE.draft}</span> : null}
    {entry.pin ? (
      <span className="entry-pin" title={ENTRY.pinned}>
        <Icon name="star" />
        <span className="vh">{ENTRY.pinned}</span>
      </span>
    ) : null}
  </>
);

/** How the panel's list is sorted: as the site lists it, by date either way, or by title. */
export type ListSort = "site" | "newest" | "oldest" | "title";

/** A list's sorts, the site's own first. */
export const SORTS: readonly ListSort[] = ["site", "newest", "oldest", "title"];

/**
 * The entries in a sort: the site's order as read; by date, newest or oldest first (an entry with
 * no date last); or by title.
 */
export const sortEntries = (list: readonly Entry[], sort: ListSort): Entry[] => {
  if (sort === "site") return [...list];
  if (sort === "title") return list.toSorted((a, b) => a.title.localeCompare(b.title));
  const way = sort === "newest" ? -1 : 1;
  return list.toSorted((a, b) =>
    !a.date || !b.date ? Number(!a.date) - Number(!b.date) : way * a.date.localeCompare(b.date),
  );
};

/** How an entry stands on its list. */
type State = NonNullable<Entry["state"]>;

/** The states, in the order the filter offers those the list's entries take. */
const STATES: readonly State[] = ["no pictures", "to check", "ready"];

/**
 * A filter over the list: everything, the pinned ones, the drafts, those that stand one way, or
 * one value of a label.
 */
export type ListFilter = "" | "pinned" | "draft" | `state:${State}` | `${string}=${string}`;

/** The entries a filter keeps. */
export const filterEntries = (
  list: readonly Entry[],
  filter: ListFilter,
  columns: readonly FieldSpec[],
): Entry[] => {
  if (filter === "") return [...list];
  if (filter === "pinned") return list.filter((e) => e.pin === true);
  if (filter === "draft") return list.filter((e) => e.draft === true);
  if (filter.startsWith("state:")) return list.filter((e) => `state:${e.state}` === filter);
  // A label's value may hold an = of its own: the field's id ends at the first.
  const at = filter.indexOf("=");
  const [id, value] = [filter.slice(0, at), filter.slice(at + 1)];
  const spec = columns.find((c) => c.id === id);
  const key = spec?.path.at(-1) ?? "";
  return list.filter((e) => String(e.facts[key] ?? "") === value);
};

/** The entries a search keeps: those whose title, summary or year holds every word typed. */
export const searchEntries = (list: readonly Entry[], query: string): Entry[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((e) => {
    const text = `${e.title} ${e.summary ?? ""} ${e.date ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
};

/** What a row says of an entry, after its title: its years, its pictures and its first labels. */
export const entryLine = (entry: Entry, columns: readonly FieldSpec[], n = 2): string =>
  [
    yearsOf(entry.date, entry.until),
    entry.pictures ? ENTRY.pictures(entry.pictures) : undefined,
    ...columns.slice(0, n).map((c) => labelWords(c, entry.facts[c.path.at(-1) ?? ""])),
  ]
    .filter(Boolean)
    .join(" · ");

/** The bar over the list: search, filter, sort, list settings and New. */
const ListBar = ({
  kinds,
  query,
  onQuery,
  filter,
  onFilter,
  sort,
  onSort,
  columns,
  states,
  go,
  onSettings,
}: {
  readonly kinds: readonly string[];
  readonly query: string;
  readonly onQuery: (q: string) => void;
  readonly filter: ListFilter;
  readonly onFilter: (f: ListFilter) => void;
  readonly sort: ListSort;
  readonly onSort: (s: ListSort) => void;
  readonly columns: readonly FieldSpec[];
  /** The ways the list's entries stand: a recipe list, which counts no pictures, never offers it. */
  readonly states: readonly State[];
  readonly go: (screen: Screen) => void;
  readonly onSettings?: (() => void) | undefined;
}) => {
  const makes = kinds.find((k) => k in ONE);
  return (
    <div className="list-bar" role="toolbar" aria-label={ENTRY.listTools}>
      <label className="list-search">
        <Icon name="search" />
        <span className="vh">{ENTRY.search}</span>
        <input
          type="search"
          value={query}
          placeholder={ENTRY.search}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      <label className="list-pick" title={ENTRY.filter} data-on={filter !== "" || undefined}>
        <Icon name="filter" />
        <span className="vh">{ENTRY.filter}</span>
        <select value={filter} onChange={(e) => onFilter(e.target.value as ListFilter)}>
          <option value="">{ENTRY.everything}</option>
          <option value="pinned">{ENTRY.pinned}</option>
          <option value="draft">{STRUCTURE.draft}</option>
          {states.length ? (
            <optgroup label={ENTRY.stateFilter}>
              {states.map((st) => (
                <option key={st} value={`state:${st}`}>
                  {ENTRY.states[st]}
                </option>
              ))}
            </optgroup>
          ) : null}
          {columns.map((c) => (
            <optgroup key={c.id} label={c.label}>
              {(c.choices ?? []).map((ch) => (
                <option key={ch.value} value={`${c.id}=${ch.value}`}>
                  {ch.words}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="list-pick" title={ENTRY.sort} data-on={sort !== "site" || undefined}>
        <Icon name="sort" />
        <span className="vh">{ENTRY.sort}</span>
        <select value={sort} onChange={(e) => onSort(e.target.value as ListSort)}>
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {ENTRY.sorts[s]}
            </option>
          ))}
        </select>
      </label>
      {onSettings ? (
        <button
          type="button"
          className="k-icon-button"
          aria-label={ENTRY.listSettings}
          title={ENTRY.listSettings}
          onClick={onSettings}
        >
          <Icon name="gear" />
        </button>
      ) : null}
      {makes ? (
        <button
          type="button"
          className="list-new"
          onClick={() => {
            sessionStorage.removeItem(NEW_TITLE_KEY);
            go({ name: "tool", tool: newScreen(makes) });
          }}
        >
          <Icon name="plus" />
          <span>{ENTRY.new}</span>
        </button>
      ) : null}
    </div>
  );
};

export const EntryList = ({
  kinds,
  where,
  go,
  onTable,
  cameFrom,
}: {
  readonly kinds: readonly string[];
  readonly where?: Readonly<Record<string, unknown>> | undefined;
  readonly go: (screen: Screen) => void;
  /** Opens the list's own screen: which filters the site's list offers. */
  readonly onTable?: (() => void) | undefined;
  /** The screen stepped back from: an entry's, whose line takes the focus again. */
  readonly cameFrom?: string | undefined;
}) => {
  const dock = useDock();
  const { entries, failed } = useEntries(kinds, where);
  const back = cameFrom === undefined ? undefined : entryOf(cameFrom);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // At Panel the entry's row takes it itself; in the table, its title's button.
    if (back === undefined || !entries || dock === "panel") return;
    box.current
      ?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(back)}"]`)
      ?.focus({ preventScroll: false });
  }, [back, entries, dock]);
  const site = useSite();
  const columns = useMemo(() => {
    // A kind the registry doesn't have lists with no label columns.
    const kind = kinds[0] === undefined ? undefined : kindOrNone(kinds[0]);
    return site && kind ? columnsOf(kind, site) : [];
  }, [site, kinds]);
  // What the list shows is kept across the reload each write brings: its search, filter, sort and,
  // at Full, the entry open beside the table.
  const kept = `list:${JSON.stringify([kinds, where ?? {}])}`;
  const [query, setQuery] = useKept(`${kept}:query`, "");
  const [filter, setFilter] = useKept<ListFilter>(`${kept}:filter`, "");
  const [sort, setSort] = useKept<ListSort>(`${kept}:sort`, "site");
  const [open, setOpen] = useKept<string>(`${kept}:open`, "");
  const typing = useContext(TypingContext);
  const list = useMemo(
    () =>
      sortEntries(
        searchEntries(filterEntries(entries?.entries ?? [], filter, columns), query),
        sort,
      ),
    [entries, filter, columns, query, sort],
  );
  if (failed)
    return <p className="quiet entries-note">{`${STRUCTURE.unreadEntries}: ${failed}`}</p>;
  if (!entries) return <p className="quiet entries-note">{STRUCTURE.loadingEntries}</p>;
  const all = entries.entries.length;
  const opened = list.find((e) => e.folder === open) ?? list[0];
  const openEntry = (entry: Entry): void => {
    if (dock === "full") setOpen(entry.folder);
    else go({ name: "row", row: entryRow(entry.folder) });
  };
  const bar = (
    <ListBar
      kinds={kinds}
      query={query}
      onQuery={setQuery}
      filter={filter}
      onFilter={setFilter}
      sort={sort}
      onSort={setSort}
      columns={columns}
      states={STATES.filter((st) => entries.entries.some((e) => e.state === st))}
      go={go}
      onSettings={onTable}
    />
  );
  const count = (
    <p className="list-count" aria-live="polite">
      {list.length === all ? ENTRY.count(all) : ENTRY.shown(list.length, all)}
    </p>
  );
  if (dock === "panel")
    return (
      <div className="entries">
        {bar}
        {count}
        {list.length === 0 ? <p className="quiet">{STRUCTURE.noEntries}</p> : null}
        <ul className="rows entry-rows" aria-label={listLabel(kinds)}>
          {list.map((entry) => (
            <li key={entry.folder} className="row-item">
              <Row
                icon="stack"
                label={entry.title}
                preview={entryLine(entry, columns)}
                marks={
                  entry.pin || entry.draft || (entry.state && entry.state !== "ready") ? (
                    <Marks entry={entry} />
                  ) : undefined
                }
                sub
                current={entry.folder === back}
                {...(entry.page
                  ? { href: `${entry.address}/` }
                  : { onOpen: () => openEntry(entry) })}
              />
            </li>
          ))}
        </ul>
      </div>
    );
  const table = (
    <EntryTable
      entries={list}
      columns={dock === "full" ? columns : columns.slice(0, 3)}
      open={dock === "full" ? opened?.folder : undefined}
      onOpen={openEntry}
      label={listLabel(kinds)}
      // At Full an entry opens beside the table; elsewhere one with a page of its own goes there.
      opensBeside={dock === "full"}
    />
  );
  return (
    <div className="entries" ref={box}>
      {bar}
      {count}
      {list.length === 0 ? <p className="quiet">{STRUCTURE.noEntries}</p> : null}
      {dock === "full" && opened ? (
        <div className="list-split">
          {table}
          <section className="list-open" aria-label={opened.title}>
            <EntryForm
              key={opened.folder}
              address={`${opened.address}/`}
              typing={typing.typing}
              onTyping={typing.onTyping}
              go={go}
            />
          </section>
        </div>
      ) : (
        table
      )}
    </div>
  );
};
