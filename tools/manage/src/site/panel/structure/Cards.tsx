// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A run of cards: which cards, by hand or by rule, and how they're ordered. By hand: the kind's
 * entries in the site's order, each with a tick (a door to a page of the site with its own words on
 * its card). By rule: the kind and how many. Either way the order comes from the sort, the same
 * the site uses (highest priority, then newest): nothing is ordered by hand. A card that names a
 * draft, or no page, is flagged; a "see all" link goes under the cards. A list page's own list
 * takes only the filters its list offers.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { kindAt, kindNamed } from "@markurtz/content/kinds";
import { formOf, isDoor, listedKinds, pickedOf, PICKED } from "@markurtz/content/rows";
import { Icon } from "../kit/icons.tsx";
import { Seg, Tip } from "../kit/parts.tsx";
import { CARDS, keepsPicks, ruleWould } from "./entry-words.ts";
import { type PageLink, type PageView, readPages } from "../api.ts";
import type { EditorProps, MakeEdits } from "../registry.ts";
import { Typed, TypingContext } from "../fields/typed.tsx";
import type { Entry } from "./api.ts";
import { useEntries, useSite } from "./EntryList.tsx";
import { bodyIndex, bodyOf, HOME_SHOWS, kindOfPage, savingBy } from "./PageRows.tsx";
import { RowActions, rowData } from "./editors.tsx";
import { useKept } from "./kept.ts";
import { STRUCTURE } from "./words.ts";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One card of a hand-picked run: its address and, for a door, its own words. */
export interface HandPick {
  readonly path: string;
  readonly words?: string;
}

/** A hand-picked run's cards, as written: an address, or an address with its own words. */
export const picksIn = (value: unknown): HandPick[] =>
  Array.isArray(value)
    ? value.flatMap((p): HandPick[] => {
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

/** A "see all" link as its row writes it. */
const moreOf = (link: { readonly words: string; readonly address: string }): string =>
  `[${link.words}](${link.address})`;

/**
 * Why a half of a "see all" link can't be written, in words; undefined when it can: the words
 * and the address must read back as the link they were typed as.
 */
export const moreProblem = (half: "words" | "address", typed: string): string | undefined => {
  if (half === "words") return typed.includes("]") ? STRUCTURE.moreWordsBad : undefined;
  return /[)\s]/.test(typed.trim()) ? STRUCTURE.moreAddressBad : undefined;
};

/** The kinds a hand-picked run may add from: the kind its cards are, or any Home shows. */
export const kindsFor = (picks: readonly HandPick[]): readonly string[] => {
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
      <div className="field-head">
        <label htmlFor={id}>{STRUCTURE.addCard}</label>
        <Tip text={STRUCTURE.addCardHelp} />
      </div>
      <input
        id={id}
        type="search"
        className="search-box"
        value={query}
        aria-describedby={`${id}-help`}
        onChange={(e) => setQuery(e.target.value)}
      />
      <span className="vh" id={`${id}-help`}>
        {STRUCTURE.addCardHelp}
      </span>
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
  const { entries, failed } = useEntries(kinds);
  const [pages, setPages] = useState<readonly PageLink[]>();
  useEffect(() => {
    let live = true;
    void readPages()
      .then((p) => live && setPages(p))
      // Pages that can't be read count as read, with none: the entries still show.
      .catch(() => live && setPages([]));
    return () => {
      live = false;
    };
  }, []);
  return useMemo(
    () => ({
      entries: newestFirst(entries?.entries ?? []),
      doors: doorsOf(pages ?? []),
      // Both lists are in (or can't be): only then is a card neither names known to be gone.
      loaded: pages !== undefined && (entries !== undefined || failed !== undefined),
    }),
    [entries, failed, pages],
  );
};

/** A hand-picked run of cards: every card it could take, in the site's order, each with a tick. */
const Picks = (
  props: EditorProps & { readonly n: number; readonly data: Record<string, unknown> },
) => {
  const { n, data, save } = props;
  const saveNow = savingBy(props.page, save, props.saveBy);
  const picks = picksIn(data["cards"]);
  const doors = picks.length > 0 && picks.every((p) => isDoor(p.path));
  const found = useFound(kindsFor(picks));
  const [query, setQuery] = useState("");
  const all = useMemo(
    () => new Map([...found.doors, ...found.entries].map((f) => [f.path, f])),
    [found],
  );
  const picked = new Map(picks.map((p) => [p.path, p]));
  const pool = doors ? found.doors : found.entries;
  // Picked cards no page has any more stay in reach, to take off.
  const gone = picks.filter((p) => found.loaded && !all.has(p.path));
  const q = query.trim().toLowerCase();
  const shown = pool.filter((f) => !q || f.title.toLowerCase().includes(q) || picked.has(f.path));
  const tick = (path: string, on: boolean): void =>
    saveNow((now) => {
      const at = picksNow(now, n);
      if (on)
        return at.includes(path)
          ? undefined
          : [{ path: ["body", n, "cards", at.length], insert: [path] }];
      const i = at.indexOf(path);
      // A run keeps one card at least: its last can't be taken off.
      return i < 0 || at.length === 1 ? undefined : [{ path: ["body", n, "cards", i] }];
    });
  const more = linkOf(data["more"]);
  // The half typed while the link has no other half yet: a link is written once it has both.
  const halves = useRef<{ words?: string; address?: string }>({});
  // Each half is written over the other as the writes before left it, so the words typed and then
  // the address (or the other way round) never write an old half back.
  const writeMore = (half: "words" | "address", typed: string): void => {
    halves.current = { ...halves.current, [half]: typed.trim() };
    saveNow((now) => {
      const row = bodyOf(now)[n];
      const was = linkOf(isRecord(row) ? row["more"] : undefined);
      const next = { ...was, ...halves.current };
      const whole = next.words !== "" && next.address !== "";
      if (whole) halves.current = {};
      return [{ path: ["body", n, "more"], value: whole ? moreOf(next) : undefined }];
    });
  };
  const searchId = useId();
  const home = props.page.address === "/";
  return (
    <>
      <div className="cards-pick-head">
        <span className="cards-count">
          {STRUCTURE.picks(picks.length, CARDS.picked)}
          {home ? <Tip text={CARDS.rowHolds} /> : null}
        </span>
        {pool.length > SEARCH_PAST ? (
          <label className="list-search" htmlFor={searchId}>
            <Icon name="search" />
            <span className="vh">{CARDS.find}</span>
            <input
              id={searchId}
              type="search"
              value={query}
              placeholder={CARDS.find}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        ) : null}
      </div>
      <ul className="cards-picks" aria-label={CARDS.which}>
        {gone.map((p) => (
          <li key={p.path}>
            <PickLine
              title={p.path}
              on
              last={picks.length === 1}
              mark={
                <span className="tag missing" title={STRUCTURE.missingHelp}>
                  {STRUCTURE.missing}
                </span>
              }
              onTick={(on) => tick(p.path, on)}
            />
          </li>
        ))}
        {shown.map((f) => {
          const on = picked.has(f.path);
          const i = picks.findIndex((p) => p.path === f.path);
          return (
            <li key={f.path}>
              <PickLine
                title={f.title}
                detail={f.date?.slice(0, 4)}
                on={on}
                last={on && picks.length === 1}
                mark={
                  f.draft ? (
                    <span className="tag draft" title={STRUCTURE.draftHelp}>
                      {STRUCTURE.draft}
                    </span>
                  ) : undefined
                }
                onTick={(next) => tick(f.path, next)}
              />
              {doors && on ? (
                <DoorWords
                  n={n}
                  i={i}
                  pick={picked.get(f.path) as HandPick}
                  title={f.title}
                  saveNow={saveNow}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && gone.length === 0 ? (
        <p className="quiet">{STRUCTURE.pickNone}</p>
      ) : null}
      {doors ? null : <MoreLink more={more} write={writeMore} />}
    </>
  );
};

/** How many a hand-picked run's list holds before it can be searched. */
const SEARCH_PAST = 8;

/** One card a run could take: its tick, its title and year, and a mark. */
const PickLine = ({
  title,
  detail,
  on,
  last,
  mark,
  onTick,
}: {
  readonly title: string;
  readonly detail?: string | undefined;
  readonly on: boolean;
  /** The run's only card: it can't be taken off. */
  readonly last: boolean;
  readonly mark?: ReactNode;
  readonly onTick: (on: boolean) => void;
}) => (
  <label className="cards-pick" data-on={on || undefined} title={last ? CARDS.lastOne : undefined}>
    <span className="k-tick">
      <input
        type="checkbox"
        checked={on}
        disabled={last}
        aria-label={title}
        onChange={(e) => onTick(e.target.checked)}
      />
      <span aria-hidden="true">
        <Icon name="check" />
      </span>
    </span>
    <span className="cards-pick-title">{title}</span>
    {mark}
    {detail ? <span className="cards-pick-detail">{detail}</span> : null}
  </label>
);

/** A door's own words on its card. */
const DoorWords = ({
  n,
  i,
  pick,
  title,
  saveNow,
}: {
  readonly n: number;
  /** Its place among the cards as drawn, which names its field; it is written where it is now. */
  readonly i: number;
  readonly pick: HandPick;
  readonly title: string;
  readonly saveNow: (make: MakeEdits) => void;
}) => {
  const id = useId();
  return (
    <div className="field door-words">
      <div className="field-head">
        <label htmlFor={id}>{STRUCTURE.cardWords(title)}</label>
        <Tip text={STRUCTURE.cardWordsHelp} />
      </div>
      <Typed
        id={id}
        field={`door-${i}`}
        rows={2}
        value={pick.words ?? ""}
        aria-describedby={`${id}-help`}
        commit={(words) =>
          saveNow((now) => {
            // The door's place as the writes before left it: a card taken off above it moves it.
            const at = picksNow(now, n).indexOf(pick.path);
            return at < 0
              ? undefined
              : [
                  {
                    path: ["body", n, "cards", at],
                    value: words.trim() ? { [pick.path]: words.trim() } : pick.path,
                  },
                ];
          })
        }
      />
      <span className="vh" id={`${id}-help`}>
        {STRUCTURE.cardWordsHelp}
      </span>
    </div>
  );
};

/** The "see all" link under a run of cards: its words and its address. */
const MoreLink = ({
  more,
  write,
}: {
  readonly more: { words: string; address: string };
  readonly write: (half: "words" | "address", typed: string) => void;
}) => {
  const id = useId();
  const [problem, setProblem] = useState<string>();
  /** Writes a half that reads back as typed; one that wouldn't is said, and stays unwritten. */
  const commit = (half: "words" | "address", typed: string): void => {
    const why = moreProblem(half, typed);
    setProblem(why);
    if (why === undefined) write(half, typed);
  };
  return (
    <fieldset className="field group" aria-describedby={`${id}-help`}>
      <legend>
        {STRUCTURE.more}
        <Tip text={STRUCTURE.moreHelp} />
      </legend>
      <div className="field">
        <label htmlFor={`${id}-w`}>{STRUCTURE.moreWords}</label>
        <Typed
          id={`${id}-w`}
          field="more-words"
          value={more.words}
          commit={(w) => commit("words", w)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-a`}>{STRUCTURE.moreAddress}</label>
        <Typed
          id={`${id}-a`}
          field="more-address"
          value={more.address}
          commit={(a) => commit("address", a)}
        />
      </div>
      <span className="vh" id={`${id}-help`}>
        {STRUCTURE.moreHelp}
      </span>
      {problem === undefined ? null : <p role="alert">{problem}</p>}
    </fieldset>
  );
};

/** A rule run's kind, in the words its kind names its entries by. */
const nounsOf = (kindName: string): string => {
  try {
    return kindNamed(kindName).nouns?.noun ?? kindName;
  } catch {
    return kindName;
  }
};

/**
 * The cards a rule shows now, as a hand-picked run starts from them: the kind's entries that
 * aren't drafts, the highest priority first and then in the site's order, as many as it shows.
 */
export const shownByRule = (list: readonly Entry[], limit: number): string[] =>
  list
    .filter((e) => !e.draft)
    .map((e, i) => ({ e, i }))
    .toSorted((a, b) => level(b.e) - level(a.e) || a.i - b.i)
    .slice(0, limit)
    .map(({ e }) => e.path);

/** An entry's level on Home: its priority, or 3 when pinned with none, else 1. */
const level = (e: Entry): number => e.priority ?? (e.pin ? 3 : 1);

/** The filters a list's row names, as written. */
const filtersIn = (row: unknown): string[] =>
  isRecord(row) && Array.isArray(row["filters"]) ? (row["filters"] as unknown[]).map(String) : [];

/** A list page's own list: only the filters the site's list offers. */
const ListSettings = ({
  n,
  data,
  saveNow,
}: {
  readonly n: number;
  readonly data: Record<string, unknown>;
  readonly saveNow: (make: MakeEdits) => void;
}) => {
  const kindName = String(data["cards"]);
  const site = useSite();
  const filters = filtersIn(data);
  const groups = [...(site?.filters.get(kindName)?.entries() ?? [])];
  return (
    <>
      <p className="row-summary">{STRUCTURE.ruleOf(nounsOf(kindName))}</p>
      {groups.length > 0 ? (
        <fieldset className="field">
          <legend>
            {STRUCTURE.filters}
            <Tip text={STRUCTURE.filtersHelp} />
          </legend>
          <div className="chips">
            {groups.map(([param, group]) => (
              <label key={param} className="chip">
                <input
                  type="checkbox"
                  checked={filters.includes(param)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    // Over the filters as the writes before left them: two quick ticks both land.
                    saveNow((now) => {
                      const was = filtersIn(bodyOf(now)[n]);
                      if (was.includes(param) === on) return undefined;
                      const next = on ? [...was, param] : was.filter((f) => f !== param);
                      return [
                        { path: ["body", n, "filters"], value: next.length > 0 ? next : undefined },
                      ];
                    });
                  }}
                />
                <span>{group.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
    </>
  );
};

/** Cards by rule: the kind's entries, as many as it shows. */
const Rule = ({
  n,
  data,
  save,
  home,
}: {
  readonly n: number;
  readonly data: Record<string, unknown>;
  readonly save: EditorProps["save"];
  /** Whether the page is Home, which shows three where no limit is set. */
  readonly home: boolean;
}) => {
  const kindName = String(data["cards"]);
  const where = isRecord(data["where"]) ? data["where"] : undefined;
  const id = useId();
  const [badLimit, setBadLimit] = useState(false);
  return (
    <div className="k-cols">
      <div className="field">
        <div className="field-head">
          <span className="field-label">{CARDS.kind}</span>
        </div>
        <p className="cards-value">
          {typeof data["limit"] === "number"
            ? STRUCTURE.upTo(data["limit"], nounsOf(kindName))
            : home
              ? STRUCTURE.upTo(HOME_SHOWS, nounsOf(kindName))
              : STRUCTURE.ruleOf(nounsOf(kindName))}
          {where
            ? ` · ${STRUCTURE.narrowed} ${Object.entries(where)
                .map(([k, v]) => `${k}: ${String(v)}`)
                .join(", ")}`
            : ""}
        </p>
      </div>
      <div className="field">
        <div className="field-head">
          <label htmlFor={id}>{STRUCTURE.limit}</label>
          <Tip text={home ? STRUCTURE.limitHelpHome : STRUCTURE.limitHelp} />
        </div>
        <Typed
          id={id}
          field="limit"
          inputMode="numeric"
          className="cards-limit"
          value={data["limit"] === undefined ? "" : String(data["limit"])}
          aria-invalid={badLimit || undefined}
          aria-describedby={badLimit ? `${id}-bad` : undefined}
          commit={(w) => {
            const v = Number(w.trim());
            // Left empty, every one shows; anything but a whole number above zero is said and
            // left unwritten, so the row keeps the limit it had.
            const bad = w.trim() !== "" && !(Number.isInteger(v) && v > 0);
            setBadLimit(bad);
            if (!bad) save([{ path: ["body", n, "limit"], value: w.trim() ? v : undefined }]);
          }}
        />
        {badLimit ? (
          <p id={`${id}-bad`} role="alert">
            {STRUCTURE.limitBad}
          </p>
        ) : null}
      </div>
    </div>
  );
};

/**
 * Which cards a run shows, by hand or by rule, and the sort they show in. Switching only shows the
 * other way, with what it would show: the row is written when that way is chosen with its button,
 * so a run of hand picks is never lost to a look at the rule, nor a rule to a look at the picks.
 */
const Which = (
  props: EditorProps & { readonly n: number; readonly data: Record<string, unknown> },
) => {
  const { n, data, save, page } = props;
  const hand = Array.isArray(data["cards"]);
  const picks = hand ? picksIn(data["cards"]) : [];
  const doors = picks.length > 0 && picks.every((p) => isDoor(p.path));
  // The kind a hand-picked run's cards are, for its rule; a rule's own.
  const kindName = hand
    ? (pickedOf(picks.find((p) => !isDoor(p.path))?.path ?? "")?.kinds[0] ?? "")
    : String(data["cards"]);
  // A rule narrowed to some of its kind turns into hand picks of those, never of the whole kind.
  const where = !hand && isRecord(data["where"]) ? data["where"] : undefined;
  const { entries } = useEntries(kindName ? listedKinds(kindName) : [], where);
  const { cards: _, where: _w, limit: _l, filters: _f, ...keep } = data;
  const written = hand ? "hand" : "rule";
  // The way shown, kept across the site's reload; the row's own until the other is looked at.
  const [looked, setLooked] = useKept<"hand" | "rule" | "">(`${page.address}#cards:${n}`, "");
  const way = looked || written;
  // The hand picks start from what the rule shows: with no limit, every entry, or Home's three.
  const limit =
    typeof data["limit"] === "number"
      ? data["limit"]
      : page.address === "/"
        ? HOME_SHOWS
        : Number.POSITIVE_INFINITY;
  const shown = shownByRule(entries?.entries ?? [], limit);
  const choose = (): void => {
    setLooked("");
    if (way === "rule")
      save([{ path: ["body", n], value: { cards: kindName, limit: picks.length, ...keep } }]);
    else if (shown.length > 0) save([{ path: ["body", n], value: { cards: shown, ...keep } }]);
  };
  return (
    <>
      <div className="cards-which">
        {doors || (hand && !kindName) ? null : (
          <Seg
            label={CARDS.which}
            options={[
              { value: "hand", label: CARDS.byHand },
              { value: "rule", label: CARDS.byRule },
            ]}
            value={way}
            onChange={(next) => setLooked(next === written ? "" : next)}
          />
        )}
        <span className="cards-sort">
          <Icon name="sort" />
          <span>{CARDS.sort}</span>
          <Tip text={CARDS.sortTip} />
        </span>
      </div>
      {way !== written ? (
        <Instead
          way={way}
          titles={
            way === "rule"
              ? [ruleWould(nounsOf(kindName), picks.length)]
              : shown.map((path) => entries?.entries.find((e) => e.path === path)?.title ?? path)
          }
          keeps={way === "rule" ? keepsPicks(picks.length) : CARDS.keepsRule}
          ready={way === "rule" ? kindName !== "" : shown.length > 0}
          onChoose={choose}
        />
      ) : hand ? (
        <Picks {...props} n={n} data={data} />
      ) : (
        <Rule n={n} data={data} save={save} home={page.address === "/"} />
      )}
    </>
  );
};

/**
 * The other way of choosing a run's cards, looked at before it is chosen: what it would show, and
 * its button, which writes the row; until it is pressed the row stays as written.
 */
const Instead = ({
  way,
  titles,
  keeps,
  ready,
  onChoose,
}: {
  readonly way: "hand" | "rule";
  readonly titles: readonly string[];
  /** The hover on what stays until the button is pressed. */
  readonly keeps: string;
  readonly ready: boolean;
  readonly onChoose: () => void;
}) => (
  <div className="cards-instead">
    <ul className="cards-would" aria-label={CARDS.would}>
      {titles.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
    <div className="cards-choose">
      <button type="button" className="action" data-primary disabled={!ready} onClick={onChoose}>
        {way === "rule" ? CARDS.chooseRule : CARDS.chooseHand}
      </button>
      <Tip text={keeps} />
    </div>
  </div>
);

/** A cards row's screen. */
export const CardsEditor = (props: EditorProps) => {
  const n = bodyIndex(props.row.id) as number;
  const data = rowData(props);
  const kind = kindOfPage(props.page);
  // A list page's list, or one of Professional's, shows every entry: only its filters here.
  const form = kind === undefined ? undefined : formOf(kind);
  const list = !Array.isArray(data["cards"]) && ((form === "list" && n === 0) || form === "lists");
  return (
    <TypingContext value={{ typing: props.typing, onTyping: props.onTyping }}>
      <div className="fields cards-screen">
        {list ? (
          <ListSettings
            n={n}
            data={data}
            saveNow={savingBy(props.page, props.save, props.saveBy)}
          />
        ) : (
          <Which {...props} n={n} data={data} />
        )}
        <RowActions {...props} />
      </div>
    </TypingContext>
  );
};
