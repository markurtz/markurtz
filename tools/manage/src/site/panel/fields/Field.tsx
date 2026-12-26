// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One field of a facts form, drawn as its spec says: words typed in, a menu of labels, tag chips,
 * a switch, a growing list, pages picked by title, links by label, a group, titles with their
 * dates, or a table. Each hands its whole new value on; words typed are handed on after a pause.
 *
 * @module
 */

import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { gearKey } from "@markurtz/media-contract/gear";
import { Icon } from "../icon.tsx";
import { Chip, Seg, Tip } from "../kit/parts.tsx";
import type { PageLink, StagedFile } from "../api.ts";
import type { FieldSpec } from "./spec.ts";
import { useUnsaved } from "../unsaved.ts";
import { Typed } from "./typed.tsx";
import {
  addOne,
  FIELD_WORDS,
  foundWords,
  itemName,
  lacksWords,
  pickDay,
  pictureWords,
  removeOne,
} from "./words.ts";

/** Every page, for picking pages by title. */
export const PagesContext = createContext<readonly PageLink[] | undefined>(undefined);

/** The lists of names other pages keep, by list (`toolkit`): each name by its key. */
export const NamesContext = createContext<
  ReadonlyMap<string, ReadonlyMap<string, string>> | undefined
>(undefined);

/** Stages a picture dropped on a field into a page's own media; none where nothing can take it. */
export interface Stager {
  /** The page's address, which keeps what a dropped picture lacks across the page's reloads. */
  readonly address: string;
  readonly stage: (file: File) => Promise<StagedFile>;
}

export const StageContext = createContext<Stager | undefined>(undefined);

/** Where what a picture dropped on a field lacks is kept until the field names another. */
const droppedKey = (address: string, field: string): string => `manage.dropped:${address}:${field}`;

/** What the picture a field names lacked when it was dropped, if this tab dropped it. */
const lackedOf = (key: string | undefined, n: unknown): readonly string[] => {
  if (key === undefined || typeof n !== "number") return [];
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) ?? "{}") as {
      n?: number;
      gaps?: string[];
    } | null;
    return kept?.n === n && Array.isArray(kept.gaps) ? kept.gaps : [];
  } catch {
    // A note that can't be read says nothing: the field still draws.
    return [];
  }
};

/** Keeps a note for the page's next load. A browser that refuses the write only loses the note. */
const keepNote = (key: string, words: string): void => {
  try {
    sessionStorage.setItem(key, words);
  } catch {
    // Storage full or switched off: the field goes on without the note.
  }
};

/** Takes a kept note, read once. One that can't be read is as good as none. */
const takeNote = (key: string): string | null => {
  try {
    const kept = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return kept;
  } catch {
    return null;
  }
};

/** A number as it is written on a page: digits, with a sign or a decimal point at most. */
const PLAIN_NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/;

/**
 * What a number box hands on: the number typed, nothing for an empty box, and any other words as
 * they are, for the fact's rule to refuse by name. `0x10` and `1e3` are words here, never 16 or 1000.
 */
export const typedNumber = (words: string): unknown => {
  const typed = words.trim();
  if (typed === "") return undefined;
  return PLAIN_NUMBER.test(typed) ? Number(typed) : words;
};

export interface FieldProps {
  readonly spec: FieldSpec;
  readonly value: unknown;
  /** Hands on the field's whole new value; undefined takes it out. */
  readonly onChange: (next: unknown) => void;
  /** Why the site refuses the value, if it does. */
  readonly error?: string | undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown): string =>
  v === undefined || v === null ? "" : typeof v === "string" ? v : String(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A whole number where the words are one, for keys that take a file's number or words. */
const numberOr = (words: string): string | number =>
  /^[1-9]\d*$/.test(words.trim()) ? Number(words.trim()) : words;

/**
 * What typed words write: a year alone as a number (`date: 2019`, as page.yaml writes it), a file's
 * number where the key takes one, and words otherwise.
 */
const typedValue = (spec: FieldSpec, words: string): unknown => {
  if (spec.type === "date" && /^\d{4}$/.test(words.trim())) return Number(words.trim());
  if (spec.id.endsWith(".plans")) return numberOr(words);
  return words;
};

/** A list with an item moved one place; the first can't go up nor the last down. */
const moved = <T,>(list: readonly T[], from: number, by: -1 | 1): T[] => {
  const to = from + by;
  const next = [...list];
  [next[from], next[to]] = [next[to] as T, next[from] as T];
  return next;
};

/**
 * A key for each row of a list that has none of its own, which goes with the row as it moves and
 * goes away with the row taken off. Keyed by its place instead, a box with words typed and not yet
 * handed on would stay put and hand them on as the row that took its place.
 *
 * @param count How many rows the list holds now.
 */
const useRowKeys = (count: number) => {
  const [held, setHeld] = useState<{ readonly keys: readonly number[]; readonly next: number }>({
    keys: [],
    next: 0,
  });
  let now = held;
  // Rows added, or changed in the file: the list keeps its first keys and grows or shrinks at its end.
  if (held.keys.length !== count) {
    const more = Math.max(0, count - held.keys.length);
    now = {
      keys: [
        ...held.keys.slice(0, count),
        ...Array.from({ length: more }, (_, i) => held.next + i),
      ],
      next: held.next + more,
    };
    setHeld(now);
  }
  return {
    keys: now.keys,
    move: (from: number, by: -1 | 1): void =>
      setHeld({ keys: moved(now.keys, from, by), next: now.next }),
    remove: (n: number): void =>
      setHeld({ keys: now.keys.filter((_, i) => i !== n), next: now.next }),
  };
};

/** Move up, Move down and Remove for one item of a list. */
const ItemTools = ({
  name,
  n,
  count,
  onMove,
  onRemove,
}: {
  readonly name: string;
  readonly n: number;
  readonly count: number;
  readonly onMove: (by: -1 | 1) => void;
  readonly onRemove: () => void;
}) => (
  <span className="item-tools">
    <button
      type="button"
      className="tool small"
      aria-label={`${FIELD_WORDS.up}: ${name}`}
      title={FIELD_WORDS.up}
      disabled={n === 0}
      onClick={() => onMove(-1)}
    >
      <Icon name="chevron-down" flip />
    </button>
    <button
      type="button"
      className="tool small"
      aria-label={`${FIELD_WORDS.down}: ${name}`}
      title={FIELD_WORDS.down}
      disabled={n === count - 1}
      onClick={() => onMove(1)}
    >
      <Icon name="chevron-down" />
    </button>
    <button
      type="button"
      className="tool small"
      aria-label={`${FIELD_WORDS.remove}: ${name}`}
      title={FIELD_WORDS.remove}
      onClick={onRemove}
    >
      <Icon name="x" />
    </button>
  </span>
);

/** A field's frame: its name, the control, what it takes and why it was refused. */
const Frame = ({
  spec,
  id,
  error,
  group,
  children,
}: {
  readonly spec: FieldSpec;
  readonly id: string;
  readonly error?: string | undefined;
  /** A set of controls (chips, a list), named by a legend rather than a label. */
  readonly group?: boolean;
  readonly children: ReactNode;
}) => {
  const described = [spec.help ? `${id}-help` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  // What a field takes is a hover on an info icon beside its name, never a sentence under it;
  // a screen reader still hears it, as the control's description.
  const name = (
    <>
      {spec.label}
      {/* A priority always has one: 1 when none is written. */}
      {spec.required || spec.type === "priority" ? null : (
        <span className="field-optional"> {FIELD_WORDS.optional}</span>
      )}
    </>
  );
  const tip = spec.help ? <Tip text={spec.help} /> : null;
  const notes = (
    <>
      {spec.help ? (
        <span className="vh" id={`${id}-help`}>
          {spec.help}
        </span>
      ) : null}
      {error ? (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
  if (group)
    return (
      <fieldset
        className="field"
        data-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
      >
        <legend>
          {name}
          {tip}
        </legend>
        {children}
        {notes}
      </fieldset>
    );
  return (
    <div className="field" data-invalid={error ? true : undefined}>
      <div className="field-head">
        <label htmlFor={id}>{name}</label>
        {tip}
      </div>
      {children}
      {notes}
    </div>
  );
};

/** The attributes every control takes: its id, what describes it and whether it is refused. */
const controlProps = (spec: FieldSpec, id: string, error: string | undefined) => {
  const described = [spec.help ? `${id}-help` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-required": spec.required || undefined,
    ...(described && { "aria-describedby": described }),
  } as const;
};

/** The first box a person types in, inside an element. */
const firstBox = (at: Element | null | undefined): HTMLElement | null =>
  at?.querySelector<HTMLElement>("input, textarea, select") ?? null;

/**
 * An Add button that moves the focus to what it added, so typing goes on there: the first box of
 * the last line of the list before it, or of the part before it when that is no list.
 */
export const AddButton = ({
  onAdd,
  children,
}: {
  readonly onAdd: () => void;
  readonly children: ReactNode;
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const [added, setAdded] = useState(0);
  useEffect(() => {
    if (added === 0) return;
    const before = ref.current?.previousElementSibling;
    const list = before?.tagName === "OL" || before?.tagName === "UL";
    firstBox(list ? before?.lastElementChild : before)?.focus();
  }, [added]);
  return (
    <button
      type="button"
      className="add"
      ref={ref}
      onClick={() => {
        onAdd();
        setAdded((n) => n + 1);
      }}
    >
      {children}
    </button>
  );
};

/** How a picture's drop went. */
type Dropped =
  | { readonly state: "staging" }
  | { readonly state: "staged"; readonly n: number; readonly gaps: readonly string[] }
  | { readonly state: "failed"; readonly message: string };

/**
 * One picture: a file of the page's own by number, dropped here or chosen, staged at once into the
 * page's media; or a site picture by its name. What a staged picture lacks is said under it.
 */
const Picture = ({ spec, value, onChange, control }: FieldProps & { readonly control: object }) => {
  const stager = useContext(StageContext);
  // The site's pictures, offered as their keys are typed.
  const pictures = useContext(NamesContext)?.get("pictures");
  const listId = useId();
  const key = stager && droppedKey(stager.address, spec.id);
  const [dropped, setDropped] = useState<Dropped>();
  const [over, setOver] = useState(false);
  // The drop in hand: one that lands after a later drop, or after the field is gone, says nothing.
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current = -1;
    },
    [],
  );
  const take = async (file: File | undefined): Promise<void> => {
    if (!file || !stager || key === undefined) return;
    turn.current += 1;
    const mine = turn.current;
    setDropped({ state: "staging" });
    try {
      const { n, gaps } = await stager.stage(file);
      // Staging changes the page's media, and the site may draw the page again: kept for then.
      keepNote(key, JSON.stringify({ n, gaps }));
      if (turn.current !== mine) return;
      setDropped({ state: "staged", n, gaps });
      onChange(n);
    } catch (e) {
      if (turn.current !== mine) return;
      setDropped({ state: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  };
  // What a staged picture lacks is said only while the field still names that picture.
  const gaps =
    dropped?.state === "staged" && dropped.n === value ? dropped.gaps : lackedOf(key, value);
  const others = gaps.filter((g) => g !== "alt text");
  return (
    <>
      {typeof value === "number" ? (
        <div className="item picture-own">
          <span>{pictureWords(value)}</span>
          <button
            type="button"
            className="tool small"
            aria-label={`${FIELD_WORDS.remove}: ${pictureWords(value)}`}
            onClick={() => onChange(undefined)}
          >
            <Icon name="x" />
          </button>
        </div>
      ) : (
        <>
          <Typed
            {...control}
            field={spec.id}
            aria-label={FIELD_WORDS.sitePicture}
            placeholder={FIELD_WORDS.sitePicture}
            list={listId}
            value={asText(value)}
            commit={(words) => onChange(typedValue(spec, words))}
          />
          <datalist id={listId}>
            {[...(pictures?.keys() ?? [])].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </datalist>
        </>
      )}
      {stager ? (
        // A file dropped on the zone lands on its file box, which lies over the whole of it.
        <label className="drop" data-over={over || undefined}>
          <Icon name="plus" /> {FIELD_WORDS.dropPicture}
          <input
            type="file"
            accept="image/*"
            className="drop-box"
            onDragEnter={() => setOver(true)}
            onDragLeave={() => setOver(false)}
            onDrop={() => setOver(false)}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              // Emptied, so the same file chosen again after a failure is a change once more.
              e.currentTarget.value = "";
              void take(file);
            }}
          />
        </label>
      ) : null}
      <output className="field-help">
        {dropped?.state === "staging" ? FIELD_WORDS.staging : null}
        {gaps.includes("alt text") ? FIELD_WORDS.noAlt : null}
        {others.length ? ` ${lacksWords(others)}` : null}
      </output>
      {dropped?.state === "failed" ? (
        <p className="field-error" role="alert">
          {dropped.message}
        </p>
      ) : null}
    </>
  );
};

/** A growing list of lines. */
const Lines = ({ spec, value, onChange }: FieldProps) => {
  const items = asList(value).map(asText);
  const rows = useRowKeys(items.length);
  return (
    <>
      <ol className="items">
        {items.map((item, n) => (
          <li key={rows.keys[n]} className="item">
            <Typed
              field={`${spec.id}.${n}`}
              aria-label={itemName(spec.label, n)}
              value={item}
              commit={(words) => onChange(items.map((x, i) => (i === n ? words : x)))}
            />
            <ItemTools
              name={itemName(spec.label, n)}
              n={n}
              count={items.length}
              onMove={(by) => {
                rows.move(n, by);
                onChange(moved(items, n, by));
              }}
              onRemove={() => {
                rows.remove(n);
                onChange(items.filter((_, i) => i !== n));
              }}
            />
          </li>
        ))}
      </ol>
      <AddButton onAdd={() => onChange([...items, ""])}>
        <Icon name="plus" /> {FIELD_WORDS.addLine}
      </AddButton>
    </>
  );
};

/** How long after a pick the add button takes the focus back as the panel is drawn again. */
const REFOCUS_MS = 10_000;

/** One thing a finder offers: what it writes, its name, and a line under it. */
interface Offer {
  readonly value: string;
  readonly name: string;
  readonly detail?: string;
}

/**
 * Things picked from a list, in order, with a search to add one: only what the list offers can be
 * added, so nothing the site would refuse is written. A value the list doesn't hold (written by
 * hand) is shown with `stray` under it, to take out.
 */
const Picker = ({
  field,
  picked,
  offers,
  onChange,
  find,
  add,
  none,
  offerOf,
  stray,
}: {
  /** The field's id, which keeps the focus's place across the page loading again. */
  readonly field: string;
  readonly picked: readonly string[];
  /** Every choice, or none until they are read. */
  readonly offers: readonly Offer[] | undefined;
  readonly onChange: (next: string[]) => void;
  /** The search box's name. */
  readonly find: string;
  /** The add button's words. */
  readonly add: string;
  /** What the search says when nothing matches. */
  readonly none: string;
  /** The offer a picked value is, or none when the list doesn't hold it. */
  readonly offerOf: (value: string) => Offer | undefined;
  readonly stray: string;
}) => {
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  // After a pick, a Remove or Escape the focus goes back to the add button, to add the next.
  const addButton = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  // The page may load again after the write; the add button takes the focus back there too.
  const mark = `manage.refocus:${location.pathname}:${field}`;
  const backHere = (): void => {
    back.current = true;
    keepNote(mark, String(Date.now()));
  };
  // Each draw after one of those: the finder is shut, and the add button is there again.
  useEffect(() => {
    if (back.current && !finding) {
      back.current = false;
      addButton.current?.focus();
    }
  });
  // Drawn again as the page loaded again soon after: the focus goes back to the add button once.
  useEffect(() => {
    const kept = Number(takeNote(mark));
    if (Date.now() - kept < REFOCUS_MS) addButton.current?.focus();
  }, [mark]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const taken = new Set(picked);
    return (offers ?? [])
      .filter((o) => !taken.has(o.value))
      .filter((o) => !q || `${o.name} ${o.detail ?? ""}`.toLowerCase().includes(q));
  }, [offers, picked, query]);
  const found = matches.slice(0, 8);
  const listId = useId();
  /** Adds a choice, and shuts the finder with the focus back on the add button. */
  const pick = (value: string): void => {
    onChange([...picked, value]);
    setQuery("");
    setFinding(false);
    backHere();
  };
  return (
    <>
      <ol className="items">
        {picked.map((value, n) => {
          const offer = offerOf(value);
          const name = offer?.name ?? value;
          return (
            // A value picked twice by hand keeps its own line.
            // oxlint-disable-next-line react/no-array-index-key
            <li key={`${n}:${value}`} className="item">
              <span className="item-name">
                <span className="row-name">{name}</span>
                {offer ? (
                  offer.detail === undefined ? null : (
                    <span className="row-detail">{offer.detail}</span>
                  )
                ) : (
                  <span className="row-detail field-error">{stray}</span>
                )}
              </span>
              <ItemTools
                name={name}
                n={n}
                count={picked.length}
                onMove={(by) => onChange(moved(picked, n, by))}
                onRemove={() => {
                  onChange(picked.filter((_, i) => i !== n));
                  backHere();
                }}
              />
            </li>
          );
        })}
      </ol>
      {finding ? (
        <div className="finder">
          <input
            type="search"
            className="search-box"
            aria-label={find}
            aria-controls={listId}
            placeholder={find}
            // The finder opens on a press of its add button, so it takes the focus at once.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter takes the first match, as the tag finder does.
              if (isEnter(e) && found[0]) {
                e.preventDefault();
                pick(found[0].value);
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setFinding(false);
                backHere();
              }
            }}
          />
          <ul className="links" id={listId} aria-label={find}>
            {found.map((o) => (
              <li key={o.value}>
                <button type="button" className="pick" onClick={() => pick(o.value)}>
                  <span className="row-name">{o.name}</span>
                  {o.detail === undefined ? null : <span className="row-detail">{o.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
          {offers ? (
            <output className="quiet">{matches.length ? foundWords(matches.length) : none}</output>
          ) : null}
        </div>
      ) : (
        <button type="button" className="add" ref={addButton} onClick={() => setFinding(true)}>
          <Icon name="plus" /> {add}
        </button>
      )}
    </>
  );
};

/** An address without its last slash, as a field writes it. */
const bare = (address: string): string => address.replace(/(.)\/$/, "$1");

/** Pages picked by title, in order, with a search to add one: of the kinds the field takes. */
const Pages = ({ spec, value, onChange }: FieldProps) => {
  const pages = useContext(PagesContext);
  const offers = useMemo(
    () =>
      pages
        ?.filter((p) => p.address !== "/")
        .filter((p) => !spec.kinds || (p.kind !== undefined && spec.kinds.includes(p.kind)))
        .map((p) => ({ value: bare(p.address), name: p.title, detail: p.address })),
    [pages, spec.kinds],
  );
  return (
    <Picker
      field={spec.id}
      picked={asList(value).map(asText)}
      offers={offers}
      offerOf={(address) => offers?.find((o) => o.value === bare(address))}
      onChange={onChange}
      find={FIELD_WORDS.findPage}
      add={FIELD_WORDS.addPage}
      none={FIELD_WORDS.noPage}
      stray={spec.kinds ? FIELD_WORDS.notOfKind : FIELD_WORDS.noSuchPage}
    />
  );
};

/** Names picked from a list another page keeps, such as Toolkit's gear. */
const Names = ({ spec, value, onChange }: FieldProps) => {
  const lists = useContext(NamesContext);
  const known = spec.names === undefined ? undefined : lists?.get(spec.names);
  const offers = useMemo(
    () => (known ? [...new Set(known.values())].map((name) => ({ value: name, name })) : undefined),
    [known],
  );
  return (
    <Picker
      field={spec.id}
      picked={asList(value).map(asText)}
      offers={offers}
      offerOf={(name) => {
        const own = known?.get(gearKey(name));
        return own === undefined ? undefined : { value: name, name };
      }}
      onChange={onChange}
      find={FIELD_WORDS.findName}
      add={FIELD_WORDS.addName}
      none={FIELD_WORDS.noName}
      stray={FIELD_WORDS.notOnToolkit}
    />
  );
};

/** The first `Link N` no row has yet, for a link added. */
const freeLabel = (pairs: readonly (readonly [string, string])[]): string => {
  const taken = new Set(pairs.map(([k]) => k.trim()));
  for (let n = pairs.length + 1; ; n += 1) if (!taken.has(`Link ${n}`)) return `Link ${n}`;
};

/** The first label two rows share, spaces at either end aside; none when each is its own. */
const sharedLabel = (pairs: readonly (readonly [string, string])[]): string | undefined => {
  const labels = pairs.map(([k]) => k.trim());
  return labels.find((k, i) => labels.indexOf(k) !== i);
};

/**
 * Links by label: each a web address, or a file of the page's own by its number. The file keeps
 * them by label, so two rows can't share one: rows that do are held as typed, with the reason,
 * and nothing is written until each label is its own. One row never takes another's place.
 */
const Links = ({ spec, value, onChange }: FieldProps) => {
  const written = Object.entries(isRecord(value) ? value : {}).map(([k, v]): [string, string] => [
    k,
    asText(v),
  ]);
  // The rows as typed, while two share a label.
  const [typed, setTyped] = useState<readonly (readonly [string, string])[]>();
  const pairs = typed ?? written;
  const shared = sharedLabel(pairs);
  const rows = useRowKeys(pairs.length);
  useUnsaved(shared === undefined ? 0 : 1);
  const note = useId();
  const write = (next: readonly (readonly [string, string])[]): void => {
    if (sharedLabel(next) !== undefined) {
      setTyped(next);
      return;
    }
    setTyped(undefined);
    onChange(Object.fromEntries(next.map(([k, v]) => [k, numberOr(v)])));
  };
  return (
    <>
      <ol className="items">
        {pairs.map(([label, to], n) => (
          <li key={rows.keys[n]} className="item pair">
            <Typed
              field={`${spec.id}.${n}.label`}
              aria-label={`${FIELD_WORDS.linkLabel}, ${itemName(spec.label, n)}`}
              aria-describedby={shared !== undefined && label.trim() === shared ? note : undefined}
              placeholder={FIELD_WORDS.linkLabel}
              value={label}
              commit={(words) => write(pairs.map((p, i) => (i === n ? ([words, to] as const) : p)))}
            />
            <Typed
              field={`${spec.id}.${n}.to`}
              aria-label={`${FIELD_WORDS.linkTo}, ${itemName(spec.label, n)}`}
              placeholder={FIELD_WORDS.linkTo}
              value={to}
              commit={(words) =>
                write(pairs.map((p, i) => (i === n ? ([label, words] as const) : p)))
              }
            />
            <ItemTools
              name={label || itemName(spec.label, n)}
              n={n}
              count={pairs.length}
              onMove={(by) => {
                rows.move(n, by);
                write(moved(pairs, n, by));
              }}
              onRemove={() => {
                rows.remove(n);
                write(pairs.filter((_, i) => i !== n));
              }}
            />
          </li>
        ))}
      </ol>
      {shared === undefined ? null : (
        <p className="field-error" role="alert" id={note}>
          {`${FIELD_WORDS.refused} ${FIELD_WORDS.linkShared(shared)}`}
        </p>
      )}
      <AddButton onAdd={() => write([...pairs, [freeLabel(pairs), ""]])}>
        <Icon name="plus" /> {FIELD_WORDS.addLink}
      </AddButton>
    </>
  );
};

/** Titles held, each with its own dates when there was more than one. */
const Titles = ({ spec, value, onChange }: FieldProps) => {
  const items = asList(value).map((t) =>
    isRecord(t)
      ? { title: asText(t["title"]), when: asText(t["when"]) }
      : { title: asText(t), when: "" },
  );
  const write = (next: { title: string; when: string }[]): void =>
    onChange(next.map((t) => (t.when.trim() ? { title: t.title, when: t.when } : t.title)));
  const rows = useRowKeys(items.length);
  return (
    <>
      <ol className="items">
        {items.map((t, n) => (
          <li key={rows.keys[n]} className="item pair">
            <Typed
              field={`${spec.id}.${n}.title`}
              aria-label={`${FIELD_WORDS.titleWords}, ${itemName(spec.label, n)}`}
              placeholder={FIELD_WORDS.titleWords}
              value={t.title}
              commit={(words) => write(items.map((x, i) => (i === n ? { ...x, title: words } : x)))}
            />
            <Typed
              field={`${spec.id}.${n}.when`}
              aria-label={`${FIELD_WORDS.titleWhen}, ${itemName(spec.label, n)}`}
              placeholder={FIELD_WORDS.titleWhen}
              value={t.when}
              commit={(words) => write(items.map((x, i) => (i === n ? { ...x, when: words } : x)))}
            />
            <ItemTools
              name={t.title || itemName(spec.label, n)}
              n={n}
              count={items.length}
              onMove={(by) => {
                rows.move(n, by);
                write(moved(items, n, by));
              }}
              onRemove={() => {
                rows.remove(n);
                write(items.filter((_, i) => i !== n));
              }}
            />
          </li>
        ))}
      </ol>
      <AddButton onAdd={() => write([...items, { title: "", when: "" }])}>
        <Icon name="plus" /> {FIELD_WORDS.addTitle}
      </AddButton>
    </>
  );
};

/** A table: rows of cells, as many cells a row as the first row has. */
const Rows = ({ spec, value, onChange }: FieldProps) => {
  const rows = asList(value).map((r) => asList(r).map(asText));
  const width = Math.max(1, rows[0]?.length ?? 1);
  const held = useRowKeys(rows.length);
  return (
    <>
      <ol className="items">
        {rows.map((row, n) => (
          <li
            key={held.keys[n]}
            className="item cells"
            style={{ "--cells": width } as React.CSSProperties}
          >
            {Array.from({ length: width }, (_, c) => (
              <Typed
                // oxlint-disable-next-line react/no-array-index-key
                key={c}
                field={`${spec.id}.${n}.${c}`}
                aria-label={`${FIELD_WORDS.cell} ${c + 1}, ${itemName(spec.label, n)}`}
                value={row[c] ?? ""}
                commit={(words) =>
                  onChange(
                    rows.map((r, i) =>
                      i === n
                        ? Array.from({ length: width }, (_cell, j) =>
                            j === c ? words : (r[j] ?? ""),
                          )
                        : r,
                    ),
                  )
                }
              />
            ))}
            <ItemTools
              name={row[0] || itemName(spec.label, n)}
              n={n}
              count={rows.length}
              onMove={(by) => {
                held.move(n, by);
                onChange(moved(rows, n, by));
              }}
              onRemove={() => {
                held.remove(n);
                onChange(rows.filter((_, i) => i !== n));
              }}
            />
          </li>
        ))}
      </ol>
      <AddButton onAdd={() => onChange([...rows, Array.from({ length: width }, () => "")])}>
        <Icon name="plus" /> {FIELD_WORDS.addRow}
      </AddButton>
    </>
  );
};

/** A group of fields under one key: there or not. */
const Group = (props: FieldProps & { readonly errors?: ReadonlyMap<string, string> }) => {
  const { spec, value, onChange, errors } = props;
  const own = isRecord(value) ? value : undefined;
  const id = useId();
  // A problem one of its own fields says is said there, once.
  const saidInside = (spec.fields ?? []).some((f) => errors?.get(f.id) === props.error);
  // Remove takes its own button away: the focus goes on to Add, which takes its place.
  const add = useRef<HTMLButtonElement>(null);
  const removed = useRef(false);
  useEffect(() => {
    if (own || !removed.current) return;
    removed.current = false;
    add.current?.focus();
  }, [own]);
  if (!own)
    return (
      <div className="field" data-invalid={props.error ? true : undefined}>
        <button
          ref={add}
          type="button"
          className="add"
          aria-describedby={props.error ? `${id}-error` : undefined}
          onClick={() => onChange({})}
        >
          <Icon name="plus" /> {addOne(spec.label)}
        </button>
        {props.error ? (
          <p className="field-error" id={`${id}-error`} role="alert">
            {props.error}
          </p>
        ) : null}
      </div>
    );
  return (
    <fieldset className="field group">
      <legend>{spec.label}</legend>
      {(spec.fields ?? []).map((f) => {
        const key = f.path.at(-1) as string;
        return (
          <Field
            key={f.id}
            spec={f}
            value={own[key]}
            error={errors?.get(f.id)}
            onChange={(next) => {
              const empty =
                next === undefined || next === "" || (Array.isArray(next) && next.length === 0);
              const { [key]: _, ...rest } = own;
              onChange(empty ? rest : { ...own, [key]: next });
            }}
          />
        );
      })}
      {props.error && !saidInside ? (
        <p className="field-error" role="alert">
          {props.error}
        </p>
      ) : null}
      <button
        type="button"
        className="add quiet-button"
        onClick={() => {
          removed.current = true;
          onChange(undefined);
        }}
      >
        <Icon name="x" /> {removeOne(spec.label)}
      </button>
    </fieldset>
  );
};

/** Whether a key is Enter meant for a finder, not one that picks a word while composing text. */
const isEnter = (e: KeyboardEvent): boolean =>
  e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;

/** A whole day as page.yaml writes it, which a calendar can show. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date: typed (a year, a month or a day, as the key takes), or picked from the calendar beside
 * it, which writes a whole day and opens on the one typed.
 */
const DateBox = ({
  spec,
  value,
  onChange,
  control,
}: FieldProps & { readonly control: ReturnType<typeof controlProps> }) => {
  const calendar = useRef<HTMLInputElement>(null);
  const text = asText(value);
  return (
    <span className="field-date">
      <Typed
        {...control}
        field={spec.id}
        value={text}
        commit={(words) => onChange(typedValue(spec, words))}
      />
      <button
        type="button"
        className="k-icon-button field-date-pick"
        aria-label={pickDay(spec.label)}
        title={pickDay(spec.label)}
        onClick={() => {
          const box = calendar.current as HTMLInputElement;
          // The day as the box beside it reads now: one just typed is not yet the saved value.
          const typed = box.parentElement?.querySelector<HTMLInputElement>(
            "input:not(.field-date-calendar)",
          );
          const now = typed?.value.trim() ?? text;
          box.value = DAY.test(now) ? now : "";
          try {
            box.showPicker();
          } catch {
            // A browser with no picker to show: the date is typed, in the box that can be seen.
            typed?.focus();
          }
        }}
      >
        <Icon name="calendar" />
      </button>
      <input
        ref={calendar}
        type="date"
        className="field-date-calendar"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          if (DAY.test(e.target.value)) onChange(e.target.value);
        }}
      />
    </span>
  );
};

/**
 * A page's tags: the ones it has as chips, each taken off by its cross, and more found by typing,
 * from the site's list for them. Only a tag the list holds can be added, so nothing the site would
 * refuse is written; one written by hand that it lacks says so on its chip.
 */
const Tags = ({ spec, value, onChange }: FieldProps) => {
  const picked = asList(value).map(asText);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const choices = spec.choices ?? [];
  const wordsOf = (v: string): string => choices.find((c) => c.value === v)?.words ?? v;
  const q = query.trim().toLowerCase();
  const matches = choices
    .filter((c) => !picked.includes(c.value))
    .filter((c) => !q || `${c.words} ${c.value}`.toLowerCase().includes(q));
  const listId = useId();
  // After a tag is added or taken off, or Escape, the focus goes back to the add button.
  const addButton = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (back.current && !finding) {
      back.current = false;
      addButton.current?.focus();
    }
  });
  const add = (v: string): void => {
    onChange([...picked, v]);
    setQuery("");
    setFinding(false);
    back.current = true;
  };
  return (
    <div className="field-tags">
      {picked.map((v, n) => (
        <Chip
          // A tag written twice by hand keeps a chip for each, taken off one at a time.
          // oxlint-disable-next-line react/no-array-index-key
          key={`${n}:${v}`}
          icon="tag"
          {...(choices.some((c) => c.value === v) ? {} : { title: FIELD_WORDS.notListed })}
          onRemove={() => {
            onChange(picked.filter((_, i) => i !== n));
            back.current = true;
          }}
        >
          {wordsOf(v)}
        </Chip>
      ))}
      {finding ? (
        <span className="finder field-tags-find">
          <input
            type="search"
            className="search-box"
            aria-label={FIELD_WORDS.findTag}
            aria-controls={listId}
            placeholder={FIELD_WORDS.findTag}
            // The finder opens on a press of its add button, so it takes the focus at once.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter that picks a word while composing text is the keyboard's, not the finder's.
              if (isEnter(e) && matches[0]) {
                e.preventDefault();
                add(matches[0].value);
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setFinding(false);
                back.current = true;
              }
            }}
          />
          <ul className="links" id={listId} aria-label={FIELD_WORDS.findTag}>
            {matches.slice(0, 8).map((c) => (
              <li key={c.value}>
                <button type="button" className="pick" onClick={() => add(c.value)}>
                  <span className="row-name">{c.words}</span>
                </button>
              </li>
            ))}
          </ul>
          <output className="quiet">
            {matches.length ? foundWords(matches.length) : FIELD_WORDS.noTag}
          </output>
        </span>
      ) : (
        <button type="button" className="add" ref={addButton} onClick={() => setFinding(true)}>
          <Icon name="plus" /> {FIELD_WORDS.addTag}
        </button>
      )}
    </div>
  );
};

/** Most words a segmented control holds, across its choices, before it is a menu instead. */
const SHORT_WORDS = 36;

/**
 * Whether a choice is short enough to show every option at once, as a segmented control: one the
 * page must make (there is no "none" to pick), of at most four options of few words.
 */
export const isShortChoice = (spec: FieldSpec): boolean =>
  spec.required &&
  (spec.choices?.length ?? 0) >= 2 &&
  (spec.choices?.length ?? 0) <= 4 &&
  (spec.choices ?? []).reduce((n, c) => n + c.words.length, 0) <= SHORT_WORDS;

/** One field, drawn as its spec says. */
export const Field = (props: FieldProps & { readonly errors?: ReadonlyMap<string, string> }) => {
  const { spec, value, onChange, error } = props;
  const id = useId();
  const control = controlProps(spec, id, error);
  switch (spec.type) {
    case "date":
      return (
        <Frame spec={spec} id={id} error={error}>
          <DateBox {...props} control={control} />
        </Frame>
      );
    case "priority":
      // One number of a few, 1 the default: picking 1 takes the key out.
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Seg
            label={spec.label}
            options={(spec.choices ?? []).map((c) => ({ value: c.value, label: c.words }))}
            value={value === undefined ? "1" : asText(value)}
            onChange={(v) => onChange(v === "1" ? undefined : Number(v))}
          />
        </Frame>
      );
    case "tags":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Tags {...props} />
        </Frame>
      );
    case "text":
    case "link":
    case "markdown":
      return (
        <Frame spec={spec} id={id} error={error}>
          <Typed
            {...control}
            field={spec.id}
            value={asText(value)}
            rows={spec.type === "markdown" ? 4 : undefined}
            inputMode={spec.type === "link" ? "url" : undefined}
            commit={(words) => onChange(typedValue(spec, words))}
          />
        </Frame>
      );
    case "number":
      return (
        <Frame spec={spec} id={id} error={error}>
          <Typed
            {...control}
            field={spec.id}
            inputMode={spec.whole ? "numeric" : "decimal"}
            value={asText(value)}
            commit={(words) => onChange(typedNumber(words))}
          />
        </Frame>
      );
    case "label":
    case "choice":
      // A short choice the page must make is a segmented control; a longer or optional one a menu.
      if (
        isShortChoice(spec) &&
        (value === undefined || spec.choices?.some((c) => c.value === asText(value)))
      )
        return (
          <Frame spec={spec} id={id} error={error} group>
            <Seg
              label={spec.label}
              options={(spec.choices ?? []).map((c) => ({ value: c.value, label: c.words }))}
              value={value === undefined ? undefined : asText(value)}
              onChange={(v) => onChange(v)}
            />
          </Frame>
        );
      return (
        <Frame spec={spec} id={id} error={error}>
          <select
            {...control}
            value={asText(value)}
            onChange={(e) => onChange(e.target.value || undefined)}
          >
            {spec.required && value !== undefined ? null : (
              <option value="">{FIELD_WORDS.none}</option>
            )}
            {(spec.choices ?? []).map((c) => (
              <option key={c.value} value={c.value}>
                {c.words}
              </option>
            ))}
            {value !== undefined &&
            asText(value) &&
            !(spec.choices ?? []).some((c) => c.value === asText(value)) ? (
              <option value={asText(value)}>{asText(value)}</option>
            ) : null}
          </select>
        </Frame>
      );
    case "labels": {
      const on = new Set(asList(value).map(asText));
      const order = (spec.choices ?? []).map((c) => c.value);
      return (
        <Frame spec={spec} id={id} error={error} group>
          <div className="chips">
            {(spec.choices ?? []).map((c) => (
              <button
                key={c.value}
                type="button"
                className="chip"
                aria-pressed={on.has(c.value)}
                onClick={() => {
                  const next = new Set(on);
                  if (next.has(c.value)) next.delete(c.value);
                  else next.add(c.value);
                  // In the list's own order, any value it doesn't know kept at the end.
                  onChange([
                    ...order.filter((v) => next.has(v)),
                    ...[...next].filter((v) => !order.includes(v)),
                  ]);
                }}
              >
                {c.words}
              </button>
            ))}
            {/* A value written by hand that the list lacks shows too, to be seen and taken off. */}
            {[...on]
              .filter((v) => !order.includes(v))
              .map((v) => (
                <button
                  key={v}
                  type="button"
                  className="chip"
                  aria-pressed
                  title={FIELD_WORDS.notAChoice}
                  onClick={() => onChange([...on].filter((x) => x !== v))}
                >
                  {v}
                </button>
              ))}
          </div>
        </Frame>
      );
    }
    case "switch":
      return (
        <div className="field field-switch" data-invalid={error ? true : undefined}>
          <label htmlFor={id}>
            <input
              {...control}
              type="checkbox"
              role="switch"
              aria-checked={value === true}
              checked={value === true}
              onChange={(e) => onChange(e.target.checked ? true : undefined)}
            />
            {spec.label}
          </label>
          {spec.help ? <Tip text={spec.help} /> : null}
          {spec.help ? (
            <span className="vh" id={`${id}-help`}>
              {spec.help}
            </span>
          ) : null}
          {error ? (
            <p className="field-error" id={`${id}-error`} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      );
    case "list":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Lines {...props} />
        </Frame>
      );
    case "pages":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Pages {...props} />
        </Frame>
      );
    case "names":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Names {...props} />
        </Frame>
      );
    case "links":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Links {...props} />
        </Frame>
      );
    case "titles":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Titles {...props} />
        </Frame>
      );
    case "rows":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Rows {...props} />
        </Frame>
      );
    case "picture":
      return (
        <Frame spec={spec} id={id} error={error} group>
          <Picture {...props} control={control} />
        </Frame>
      );
    case "group":
      return <Group {...props} />;
    default:
      return null;
  }
};
