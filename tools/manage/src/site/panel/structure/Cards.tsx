// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A run of cards. Picked by hand: its cards in order (drag a grip, or the arrow keys, to reorder;
 * × takes one off), each card's own words where it is a door to a page of the site, a picker to add
 * one (its kind's entries, newest first, the picked ones marked) and its "see all" link. A card
 * that names a draft, or no page, is flagged. By rule: the kind, how many, the filters a list page
 * offers and, on a list page, its entries as a Table.
 *
 * @module
 */

import { useEffect, useId, useMemo, useState } from "react";
import { kindAt, kindNamed } from "@markurtz/content/kinds";
import { formOf, isDoor, listedKinds, pickedOf, PICKED } from "@markurtz/content/rows";
import { readSite, type Site } from "@markurtz/content/site";
import { Icon } from "../icon.tsx";
import { type PageLink, type PageView, readPages, readSettings } from "../api.ts";
import type { EditorProps } from "../registry.ts";
import { Typed, TypingContext } from "../fields/typed.tsx";
import type { Entry } from "./api.ts";
import { useEntries } from "./EntryList.tsx";
import { bodyIndex, bodyOf, kindOfPage, savingBy } from "./PageRows.tsx";
import { RowActions, rowData } from "./editors.tsx";
import { Said, useSortable } from "./sortable.tsx";
import { Table } from "./Table.tsx";
import { STRUCTURE } from "./words.ts";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One card of a hand-picked run: its address and, for a door, its own words. */
export interface Pick {
  readonly path: string;
  readonly words?: string;
}

/** A hand-picked run's cards, as written: an address, or an address with its own words. */
export const picksIn = (value: unknown): Pick[] =>
  Array.isArray(value)
    ? value.flatMap((p): Pick[] => {
        if (typeof p === "string") return [{ path: p }];
        if (!isRecord(p)) return [];
        const [path, words] = Object.entries(p)[0] ?? [];
        return path === undefined
          ? []
          : [{ path, ...(typeof words === "string" && words && { words }) }];
      })
    : [];

/** The cards of body row `n` as the page has them now: their addresses. */
const picksNow = (page: PageView, n: number): string[] => {
  const row = bodyOf(page)[n];
  return picksIn(isRecord(row) ? row["cards"] : undefined).map((p) => p.path);
};

/** A "see all" link's words and address, from its Markdown. */
export const linkOf = (more: unknown): { words: string; address: string } => {
  const m = typeof more === "string" ? /^\[([^\]]*)\]\(([^)\s]*)\)$/.exec(more.trim()) : null;
  return { words: m?.[1] ?? "", address: m?.[2] ?? "" };
};

/** The kinds a hand-picked run may add from: the kind its cards are, or any Home shows. */
export const kindsFor = (picks: readonly Pick[]): readonly string[] => {
  const first = picks.find((p) => !isDoor(p.path));
  const group = first ? pickedOf(first.path) : undefined;
  return group ? group.kinds : PICKED.flatMap((p) => p.kinds);
};

/** Every page and entry the picker can find, with its title and whether it is a draft. */
interface Found {
  readonly path: string;
  readonly title: string;
  readonly date?: string;
  readonly draft?: boolean;
}

/** Entries as the picker shows them: newest first. */
const newestFirst = (list: readonly Entry[]): Found[] =>
  list
    .map((e) => ({
      path: e.path,
      title: e.title,
      ...(e.date !== undefined && { date: e.date }),
      ...(e.draft && { draft: true }),
    }))
    .toSorted((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

/** Pages of their own (the doors), from every page. */
const doorsOf = (pages: readonly PageLink[]): Found[] =>
  pages
    .map((p) => ({ path: p.address === "/" ? "/" : p.address.replace(/\/$/, ""), title: p.title }))
    // A page of a kind that holds no entries: one the site shows at its own folder's address.
    .filter((p) => kindAt(p.path)?.folder.includes("<slug>") === false);

/** The picker: search by title, newest first, the cards already picked marked. */
export const Picker = ({
  found,
  picked,
  onPick,
}: {
  readonly found: readonly Found[];
  readonly picked: ReadonlySet<string>;
  readonly onPick: (path: string) => void;
}) => {
  const id = useId();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = found.filter((f) => !q || f.title.toLowerCase().includes(q)).slice(0, 40);
  return (
    <div className="field picker">
      <label htmlFor={id}>{STRUCTURE.addCard}</label>
      <input
        id={id}
        type="search"
        className="search-box"
        value={query}
        aria-describedby={`${id}-help`}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p className="field-help" id={`${id}-help`}>
        {STRUCTURE.addCardHelp}
      </p>
      {shown.length === 0 ? <p className="quiet">{STRUCTURE.pickNone}</p> : null}
      <ul className="rows" aria-label={STRUCTURE.addCard}>
        {shown.map((f) => {
          const on = picked.has(f.path);
          return (
            <li key={f.path}>
              <button
                type="button"
                className="row"
                aria-pressed={on}
                aria-disabled={on}
                onClick={() => !on && onPick(f.path)}
              >
                <span className="row-name">{f.title}</span>
                <span className="row-detail">
                  {on ? STRUCTURE.picked : f.draft ? STRUCTURE.draft : (f.date ?? "")}
                </span>
                <Icon name={on ? "check" : "plus"} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/** Every page and every entry of some kinds, for the picker and the cards' titles. */
export const useFound = (kinds: readonly string[]) => {
  const { entries } = useEntries(kinds);
  const [pages, setPages] = useState<readonly PageLink[]>([]);
  useEffect(() => {
    let live = true;
    void readPages()
      .then((p) => live && setPages(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return useMemo(
    () => ({ entries: newestFirst(entries?.entries ?? []), doors: doorsOf(pages) }),
    [entries, pages],
  );
};

/** A hand-picked run of cards. */
const Picks = (
  props: EditorProps & { readonly n: number; readonly data: Record<string, unknown> },
) => {
  const { n, data, save } = props;
  const saveNow = savingBy(props.page, save, props.saveBy);
  const picks = picksIn(data["cards"]);
  const doors = picks.length > 0 && picks.every((p) => isDoor(p.path));
  const found = useFound(kindsFor(picks));
  const all = useMemo(
    () => new Map([...found.doors, ...found.entries].map((f) => [f.path, f])),
    [found],
  );
  const sort = useSortable({
    count: picks.length,
    placesOf: (i) =>
      Array.from({ length: picks.length + 1 }, (_, to) => to).filter(
        (to) => to !== i && to !== i + 1,
      ),
    nameOf: (i) => all.get(picks[i]?.path ?? "")?.title ?? picks[i]?.path ?? "",
    // By card, against the cards as the writes before left them.
    onMove: (i, to) =>
      saveNow((now) => {
        const at = picksNow(now, n);
        const from = at.indexOf(picks[i]?.path ?? "");
        const before = to < picks.length ? at.indexOf(picks[to]?.path ?? "") : at.length;
        if (from < 0 || before < 0 || before === from || before === from + 1) return undefined;
        return [{ path: ["body", n, "cards", from], moveTo: before > from ? before - 1 : before }];
      }),
  });
  const more = linkOf(data["more"]);
  const writeMore = (words: string, address: string): void =>
    save([
      {
        path: ["body", n, "more"],
        value: words.trim() && address.trim() ? `[${words.trim()}](${address.trim()})` : undefined,
      },
    ]);
  const pool = doors || picks.length === 0 ? [...found.doors, ...found.entries] : found.entries;
  return (
    <>
      <fieldset className="field">
        <legend>{STRUCTURE.cards}</legend>
        {picks.length === 0 ? <p className="quiet">{STRUCTURE.cardsNone}</p> : null}
        <ul className="rows pick-rows">
          {picks.map((p, i) => {
            const hit = all.get(p.path);
            const title = hit?.title ?? p.path;
            return (
              <li
                key={p.path}
                ref={sort.rowRef(i)}
                className="row-item"
                data-lifted={sort.lifted === i || undefined}
                data-drop={sort.line === i || undefined}
              >
                <div className="row-line">
                  <button
                    type="button"
                    className="grip"
                    aria-label={STRUCTURE.move(title)}
                    aria-describedby="manage-move-help"
                    {...sort.gripProps(i)}
                  >
                    <svg className="grip-dots" viewBox="0 0 8 14" aria-hidden="true">
                      {[2, 7, 12].flatMap((y) => [
                        <circle key={`a${y}`} cx="2" cy={y} r="1.2" />,
                        <circle key={`b${y}`} cx="6" cy={y} r="1.2" />,
                      ])}
                    </svg>
                  </button>
                  <span className="pick-name">
                    <span className="row-name">{title}</span>
                    {hit?.draft ? (
                      <span className="tag draft" title={STRUCTURE.draftHelp}>
                        {STRUCTURE.draft}
                      </span>
                    ) : null}
                    {!hit && (found.entries.length > 0 || found.doors.length > 0) ? (
                      <span className="tag missing" title={STRUCTURE.missingHelp}>
                        {STRUCTURE.missing}
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="tool small"
                    aria-label={STRUCTURE.takeOff(title)}
                    title={STRUCTURE.takeOff(title)}
                    disabled={picks.length === 1}
                    onClick={() =>
                      saveNow((now) => {
                        const at = picksNow(now, n).indexOf(p.path);
                        return at < 0 ? undefined : [{ path: ["body", n, "cards", at] }];
                      })
                    }
                  >
                    <Icon name="x" />
                  </button>
                </div>
                {doors ? <DoorWords n={n} i={i} pick={p} title={title} save={save} /> : null}
              </li>
            );
          })}
          {sort.line === picks.length ? (
            <li className="row-item drop-end" aria-hidden="true" />
          ) : null}
        </ul>
        <Said words={sort.said} />
        <p className="said-help" id="manage-move-help">
          {STRUCTURE.moveHelp}
        </p>
      </fieldset>
      <Picker
        found={pool}
        picked={new Set(picks.map((p) => p.path))}
        onPick={(path) =>
          saveNow((now) => [
            { path: ["body", n, "cards", picksNow(now, n).length], insert: [path] },
          ])
        }
      />
      {doors ? null : <MoreLink more={more} write={writeMore} />}
    </>
  );
};

/** A door's own words on its card. */
const DoorWords = ({
  n,
  i,
  pick,
  title,
  save,
}: {
  readonly n: number;
  readonly i: number;
  readonly pick: Pick;
  readonly title: string;
  readonly save: EditorProps["save"];
}) => {
  const id = useId();
  return (
    <div className="field door-words">
      <label htmlFor={id}>{STRUCTURE.cardWords(title)}</label>
      <Typed
        id={id}
        field={`door-${i}`}
        rows={2}
        value={pick.words ?? ""}
        aria-describedby={`${id}-help`}
        commit={(words) =>
          save([
            {
              path: ["body", n, "cards", i],
              value: words.trim() ? { [pick.path]: words.trim() } : pick.path,
            },
          ])
        }
      />
      <p className="field-help" id={`${id}-help`}>
        {STRUCTURE.cardWordsHelp}
      </p>
    </div>
  );
};

/** The "see all" link under a run of cards: its words and its address. */
const MoreLink = ({
  more,
  write,
}: {
  readonly more: { words: string; address: string };
  readonly write: (words: string, address: string) => void;
}) => {
  const id = useId();
  const [words, setWords] = useState(more.words);
  const [address, setAddress] = useState(more.address);
  return (
    <fieldset className="field group" aria-describedby={`${id}-help`}>
      <legend>{STRUCTURE.more}</legend>
      <div className="field">
        <label htmlFor={`${id}-w`}>{STRUCTURE.moreWords}</label>
        <Typed
          id={`${id}-w`}
          field="more-words"
          value={more.words}
          commit={(w) => {
            setWords(w);
            write(w, address);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-a`}>{STRUCTURE.moreAddress}</label>
        <Typed
          id={`${id}-a`}
          field="more-address"
          value={more.address}
          commit={(a) => {
            setAddress(a);
            write(words, a);
          }}
        />
      </div>
      <p className="field-help" id={`${id}-help`}>
        {STRUCTURE.moreHelp}
      </p>
    </fieldset>
  );
};

/** The filters a kind's list can offer, from site.yaml. */
const useSite = (): Site | undefined => {
  const [site, setSite] = useState<Site>();
  useEffect(() => {
    let live = true;
    void readSettings()
      .then((s) => live && setSite(readSite(s.raw)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return site;
};

/** Cards by rule: every entry of a kind. */
const Rule = (
  props: EditorProps & { readonly n: number; readonly data: Record<string, unknown> },
) => {
  const { page, n, data, save, go } = props;
  const kindName = String(data["cards"]);
  const where = isRecord(data["where"]) ? data["where"] : undefined;
  const kind = kindOfPage(page);
  // A list page's list, or one of Professional's, shows every entry: its Table, no count.
  const form = kind === undefined ? undefined : formOf(kind);
  const list = (form === "list" && n === 0) || form === "lists";
  const site = useSite();
  const { entries } = useEntries(listedKinds(kindName), where);
  const nouns = (() => {
    try {
      return kindNamed(kindName).nouns?.noun ?? kindName;
    } catch {
      return kindName;
    }
  })();
  const filters = Array.isArray(data["filters"]) ? (data["filters"] as unknown[]).map(String) : [];
  const groups = [...(site?.filters.get(kindName)?.entries() ?? [])];
  const id = useId();
  return (
    <>
      <p className="row-summary">
        {STRUCTURE.ruleOf(nouns)}
        {where
          ? ` · ${STRUCTURE.narrowed} ${Object.entries(where)
              .map(([k, v]) => `${k}: ${String(v)}`)
              .join(", ")}`
          : ""}
      </p>
      {list ? null : (
        <div className="field">
          <label htmlFor={id}>{STRUCTURE.limit}</label>
          <Typed
            id={id}
            field="limit"
            inputMode="numeric"
            value={data["limit"] === undefined ? "" : String(data["limit"])}
            aria-describedby={`${id}-help`}
            commit={(w) => {
              const v = Number(w.trim());
              save([
                {
                  path: ["body", n, "limit"],
                  value: w.trim() && Number.isInteger(v) && v > 0 ? v : undefined,
                },
              ]);
            }}
          />
          <p className="field-help" id={`${id}-help`}>
            {STRUCTURE.limitHelp}
          </p>
        </div>
      )}
      {list && groups.length > 0 ? (
        <fieldset className="field">
          <legend>{STRUCTURE.filters}</legend>
          <div className="chips">
            {groups.map(([param, group]) => (
              <label key={param} className="chip">
                <input
                  type="checkbox"
                  checked={filters.includes(param)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...filters, param]
                      : filters.filter((f) => f !== param);
                    save([
                      { path: ["body", n, "filters"], value: next.length > 0 ? next : undefined },
                    ]);
                  }}
                />
                <span>{group.name}</span>
              </label>
            ))}
          </div>
          <p className="field-help">{STRUCTURE.filtersHelp}</p>
        </fieldset>
      ) : null}
      {list ? (
        <Table kinds={listedKinds(kindName)} where={where} go={go} />
      ) : (
        <div className="row-actions">
          <button
            type="button"
            className="pill"
            aria-describedby={`${id}-hand`}
            disabled={!entries}
            onClick={() => {
              const limit = typeof data["limit"] === "number" ? data["limit"] : 3;
              const shown = newestFirst(entries?.entries ?? []).filter((e) => !e.draft);
              const { cards: _, where: _w, limit: _l, filters: _f, ...keep } = data;
              save([
                {
                  path: ["body", n],
                  value: { cards: shown.slice(0, limit).map((e) => e.path), ...keep },
                },
              ]);
            }}
          >
            {STRUCTURE.byHand}
          </button>
          <p className="field-help" id={`${id}-hand`}>
            {STRUCTURE.byHandHelp}
          </p>
        </div>
      )}
    </>
  );
};

/** A cards row's screen. */
export const CardsEditor = (props: EditorProps) => {
  const n = bodyIndex(props.row.id) as number;
  const data = rowData(props);
  return (
    <TypingContext value={{ typing: props.typing, onTyping: props.onTyping }}>
      <div className="fields">
        {Array.isArray(data["cards"]) ? (
          <Picks {...props} n={n} data={data} />
        ) : (
          <Rule {...props} n={n} data={data} />
        )}
        <RowActions {...props} />
      </div>
    </TypingContext>
  );
};
