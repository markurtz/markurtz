// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A Toolkit gear row, edited in the panel: its kind of gear and one line on it, whether it's
 * hidden, its groups of things in use (each a name over its things, each thing a name and why), and
 * the things no longer used. Things are moved, added and taken out in place. The row is written in
 * the page format's shortest form (`name`, `name: why`); other names a camera writes into its photos
 * (`exif`) are kept as they are. A row the site would refuse (a group with no things, two groups of
 * one name, a name left empty) stays in the panel with the reason and isn't written.
 *
 * @module
 */

import { useId, useMemo, useState } from "react";
import type { EditorProps } from "../registry.ts";
import { Icon } from "../kit/icons.tsx";
import { Menu, Tip } from "../kit/parts.tsx";
import { Typed, TypingContext } from "../fields/typed.tsx";
import { FIELD_WORDS } from "../fields/words.ts";
import { AddButton } from "../fields/Field.tsx";
import { GEAR_WORDS, thingName } from "./words.ts";

/**
 * Each group and thing's own key while the panel draws it, so one moved or taken out takes its
 * fields with it. The file has no such key; a row read again keeps the keys it had, by place.
 */
const KEY = Symbol("key");
let lastKey = 0;
const newKey = (): number => ++lastKey;

/** One thing, as the editor holds it. */
interface Thing {
  readonly [KEY]?: number;
  readonly name: string;
  readonly why: string;
  readonly exif?: readonly string[];
}

/** One group of things in use. */
interface Group {
  readonly [KEY]?: number;
  readonly name: string;
  readonly things: readonly Thing[];
}

/** The row, as the editor holds it. */
interface Run {
  readonly name: string;
  readonly summary: string;
  readonly hidden: boolean;
  readonly groups: readonly Group[];
  readonly past: readonly Thing[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown): string => (typeof v === "string" ? v : "");

/** A thing as page.yaml writes it: `name`, `name: why`, or `name: { why, exif }`. */
const thingOf = (item: unknown): Thing => {
  if (typeof item === "string") return { name: item, why: "" };
  const [name = "", value] = Object.entries(isRecord(item) ? item : {})[0] ?? [];
  if (typeof value === "string") return { name, why: value };
  if (isRecord(value))
    return {
      name,
      why: asText(value["why"]),
      ...(Array.isArray(value["exif"]) && { exif: value["exif"].map(String) }),
    };
  return { name, why: "" };
};

/** A thing in the shortest form the format takes. */
const writtenThing = (t: Thing): unknown => {
  const name = t.name.trim();
  const why = t.why.trim();
  if (t.exif?.length) return { [name]: { ...(why && { why }), exif: t.exif } };
  return why ? { [name]: why } : name;
};

/** The row read from the page's body. */
const runOf = (row: unknown): Run => {
  const raw = isRecord(row) ? row : {};
  const groups = isRecord(raw["groups"]) ? raw["groups"] : {};
  return {
    name: asText(raw["gear"]),
    summary: asText(raw["summary"]),
    hidden: raw["hidden"] === true,
    groups: Object.entries(groups).map(([name, items]) => ({
      name,
      things: (Array.isArray(items) ? items : []).map(thingOf),
    })),
    past: (Array.isArray(raw["past"]) ? raw["past"] : []).map(thingOf),
  };
};

/** A new thing or group, with a key of its own. */
const newThing = (): Thing => ({ [KEY]: newKey(), name: "", why: "" });
const newGroup = (): Group => ({ [KEY]: newKey(), name: "", things: [newThing()] });

/** Items with the keys of the ones that had their places before, or new keys. */
const keyed = <T extends { readonly [KEY]?: number }>(
  items: readonly T[],
  before: readonly T[] | undefined,
): T[] => items.map((item, i) => ({ ...item, [KEY]: item[KEY] ?? before?.[i]?.[KEY] ?? newKey() }));

/** A row read again, keyed as the one drawn before it. */
const keyedRun = (run: Run, before: Run | undefined): Run => ({
  ...run,
  groups: keyed(run.groups, before?.groups).map((g, i) =>
    Object.assign(g, { things: keyed(g.things, before?.groups[i]?.things) }),
  ),
  past: keyed(run.past, before?.past),
});

/** Whether a thing is still to be filled in. */
const blank = (t: Thing): boolean => !t.name.trim() && !t.why.trim() && !t.exif?.length;

/** Whether a thing holds something (a why, the names a camera writes) but no name to hold it by. */
const nameless = (t: Thing): boolean => !t.name.trim() && !blank(t);

/** The row as it is written: words trimmed, blanks left out. */
const writtenOf = (run: Run) => ({
  name: run.name.trim(),
  summary: run.summary.trim(),
  hidden: run.hidden,
  groups: Object.fromEntries(
    run.groups.map((g) => [g.name.trim(), g.things.filter((t) => !blank(t)).map(writtenThing)]),
  ),
  past: run.past.filter((t) => !blank(t)).map(writtenThing),
});

/** Whether two values are written differently. */
const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/**
 * The edits that turn one set of groups into another. With the same names in the same order,
 * only the groups that changed are written, so the rest of the file's groups stay as typed;
 * a group added, taken out, renamed or moved writes them all.
 */
const groupEdits = (
  now: Readonly<Record<string, unknown>>,
  was: Readonly<Record<string, unknown>>,
): { path: string[]; value: unknown }[] => {
  if (!differs(now, was)) return [];
  if (differs(Object.keys(now), Object.keys(was))) return [{ path: [], value: now }];
  return Object.keys(now)
    .filter((name) => differs(now[name], was[name]))
    .map((name) => ({ path: [name], value: now[name] }));
};

/** Whether two rows write the same. */
const same = (a: Run, b: Run): boolean =>
  JSON.stringify(writtenOf(a)) === JSON.stringify(writtenOf(b));

/** Whether a row has a thing still to fill in. */
const hasBlanks = (run: Run): boolean =>
  run.past.some(blank) || run.groups.some((g) => g.things.some(blank));

/** A name that is a whole number, which a list written by name puts first. */
const WHOLE_NUMBER = /^(0|[1-9]\d*)$/;

/** Why the site would refuse the row, by the place it's about; empty when it takes it. */
const problemsOf = (run: Run): Map<string, string> => {
  const found = new Map<string, string>();
  if (!run.name.trim()) found.set("name", GEAR_WORDS.needed);
  if (!run.summary.trim()) found.set("summary", GEAR_WORDS.needed);
  const seen = new Set<string>();
  run.groups.forEach((g, n) => {
    const name = g.name.trim();
    if (!name) found.set(`group.${n}`, GEAR_WORDS.needed);
    else if (seen.has(name)) found.set(`group.${n}`, GEAR_WORDS.groupTwice);
    // The groups are written by name, and a name that is a whole number goes ahead of the
    // rest however they were ordered, so its place could not be kept.
    else if (WHOLE_NUMBER.test(name)) found.set(`group.${n}`, GEAR_WORDS.groupNumber);
    seen.add(name);
    if (!run.hidden && g.things.every(blank)) found.set(`group.${n}.things`, GEAR_WORDS.groupEmpty);
    g.things.forEach((t, i) => {
      if (nameless(t)) found.set(`group.${n}.${i}`, GEAR_WORDS.needed);
    });
  });
  run.past.forEach((t, i) => {
    if (nameless(t)) found.set(`past.${i}`, GEAR_WORDS.needed);
  });
  return found;
};

/** A list with an item moved one place; the first can't go up nor the last down. */
const moved = <T,>(list: readonly T[], from: number, by: -1 | 1): T[] => {
  const next = [...list];
  [next[from], next[from + by]] = [next[from + by] as T, next[from] as T];
  return next;
};

/** Move up, Move down and Remove for one item, in its menu. */
const Tools = ({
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
  <Menu
    label={GEAR_WORDS.more(name)}
    items={[
      { label: FIELD_WORDS.up, icon: "up", disabled: n === 0, onPick: () => onMove(-1) },
      { label: FIELD_WORDS.down, icon: "down", disabled: n === count - 1, onPick: () => onMove(1) },
      { label: FIELD_WORDS.remove, icon: "trash", danger: true, onPick: onRemove },
    ]}
  />
);

/** A list of things: each a name and why, moved, taken out and added to. */
const Things = ({
  field,
  list,
  things,
  problems,
  at,
  onChange,
}: {
  /** Its place, for the typed fields' names: `group.0`, `past`. */
  readonly field: string;
  /** Its name, for its controls. */
  readonly list: string;
  readonly things: readonly Thing[];
  readonly problems: ReadonlyMap<string, string>;
  readonly at: string;
  readonly onChange: (next: readonly Thing[]) => void;
}) => (
  <>
    <ol className="items things">
      {things.map((t, n) => {
        const name = t.name || thingName(list, n);
        const problem = problems.get(`${at}.${n}`);
        return (
          <li key={t[KEY]} className="item thing">
            <Typed
              className="thing-name"
              field={`${field}.${n}.name`}
              aria-label={`${GEAR_WORDS.thing}, ${thingName(list, n)}`}
              aria-invalid={problem ? true : undefined}
              placeholder={GEAR_WORDS.thing}
              value={t.name}
              commit={(words) =>
                onChange(things.map((x, i) => (i === n ? { ...x, name: words } : x)))
              }
            />
            <Typed
              className="thing-why"
              field={`${field}.${n}.why`}
              aria-label={`${GEAR_WORDS.why}, ${thingName(list, n)}`}
              placeholder={GEAR_WORDS.why}
              value={t.why}
              commit={(words) =>
                onChange(things.map((x, i) => (i === n ? { ...x, why: words } : x)))
              }
            />
            <Tools
              name={name}
              n={n}
              count={things.length}
              onMove={(by) => onChange(moved(things, n, by))}
              onRemove={() => onChange(things.filter((_, i) => i !== n))}
            />
            {problem ? (
              <p className="field-error item-note" role="alert">
                {`${GEAR_WORDS.refused} ${problem}`}
              </p>
            ) : null}
            {t.exif?.length ? (
              <p className="quiet item-note">{`${GEAR_WORDS.alsoNamed}: ${t.exif.join(", ")}`}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
    <AddButton onAdd={() => onChange([...things, newThing()])}>
      <Icon name="plus" /> {GEAR_WORDS.addThing}
    </AddButton>
  </>
);

/** One line of the row's own words: its name or its summary. */
const Line = ({
  field,
  label,
  help,
  value,
  problem,
  commit,
}: {
  readonly field: string;
  readonly label: string;
  readonly help?: string;
  readonly value: string;
  readonly problem: string | undefined;
  readonly commit: (words: string) => void;
}) => {
  const id = useId();
  const described = [help ? `${id}-help` : "", problem ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field" data-invalid={problem ? true : undefined}>
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {help ? <Tip text={help} /> : null}
      </div>
      <Typed
        id={id}
        field={field}
        value={value}
        commit={commit}
        aria-required
        aria-invalid={problem ? true : undefined}
        {...(described && { "aria-describedby": described })}
      />
      {help ? (
        <span className="vh" id={`${id}-help`}>
          {help}
        </span>
      ) : null}
      {problem ? (
        <p className="field-error" id={`${id}-error`} role="alert">
          {`${GEAR_WORDS.refused} ${problem}`}
        </p>
      ) : null}
    </div>
  );
};

/** The gear row's editor. */
export const Gear = ({ page, row, save, typing, onTyping }: EditorProps) => {
  const n = Number(row.id.split(".")[1]);
  const raw: unknown = Array.isArray(page.doc["body"]) ? page.doc["body"][n] : undefined;
  const fromFile = useMemo(() => runOf(raw), [raw]);
  // The row as the panel holds it: the file's, or edits not written yet (blank lines, refusals).
  const [held, setHeld] = useState<Run>();
  // The file's row as last read, keyed place by place as the row drawn before it.
  const [read, setRead] = useState(() => ({ from: fromFile, run: keyedRun(fromFile, undefined) }));
  // The rows the panel has sent to be written and not yet seen in the file.
  const [sent, setSent] = useState<readonly string[]>([]);
  if (read.from !== fromFile) {
    setRead({ from: fromFile, run: keyedRun(fromFile, held ?? read.run) });
    // A row in the file that is neither what the panel holds nor one it sent came from outside
    // (an Undo, another window, an editor): it shows, in place of edits made over the old one.
    const now = JSON.stringify(writtenOf(fromFile));
    if (held && !same(held, fromFile) && !sent.includes(now)) setHeld(undefined);
    if (sent.length) setSent([]);
  }
  const run = held ?? read.run;
  const problems = useMemo(() => problemsOf(run), [run]);
  const typingState = useMemo(() => ({ typing, onTyping }), [typing, onTyping]);
  const groupsId = useId();
  const pastId = useId();

  // Once the file holds what the panel does, with nothing left to fill in, the file's row shows.
  if (held && !hasBlanks(held) && same(held, fromFile)) setHeld(undefined);

  const change = (next: Run): void => {
    setHeld(next);
    if (problemsOf(next).size > 0) return;
    const now = writtenOf(next);
    const was = writtenOf(fromFile);
    const at = ["body", n];
    const edits = [
      ...(differs(now.name, was.name) ? [{ path: [...at, "gear"], value: now.name }] : []),
      ...(differs(now.summary, was.summary)
        ? [{ path: [...at, "summary"], value: now.summary }]
        : []),
      ...(differs(now.hidden, was.hidden)
        ? [{ path: [...at, "hidden"], value: now.hidden || undefined }]
        : []),
      ...groupEdits(now.groups, was.groups).map((e) => ({
        path: [...at, "groups", ...e.path],
        value: e.value,
      })),
      ...(differs(now.past, was.past)
        ? [{ path: [...at, "past"], value: now.past.length ? now.past : undefined }]
        : []),
    ];
    if (!edits.length) return;
    setSent((before) => [...before, JSON.stringify(now)]);
    save(edits);
  };

  const groups = (next: readonly Group[]): void => change({ ...run, groups: next });

  return (
    <TypingContext.Provider value={typingState}>
      <form className="fields gear-form" onSubmit={(e) => e.preventDefault()} noValidate>
        <div className="k-cols">
          <Line
            field="gear.name"
            label={GEAR_WORDS.name}
            value={run.name}
            problem={problems.get("name")}
            commit={(words) => change({ ...run, name: words })}
          />
          <Line
            field="gear.summary"
            label={GEAR_WORDS.summary}
            help={GEAR_WORDS.summaryHelp}
            value={run.summary}
            problem={problems.get("summary")}
            commit={(words) => change({ ...run, summary: words })}
          />
        </div>
        <div className="field field-switch">
          <label>
            <input
              type="checkbox"
              role="switch"
              aria-checked={run.hidden}
              aria-describedby={`${groupsId}-hidden`}
              checked={run.hidden}
              onChange={(e) => change({ ...run, hidden: e.target.checked })}
            />
            {GEAR_WORDS.hidden}
          </label>
          <Tip text={GEAR_WORDS.hiddenHelp} />
          <span className="vh" id={`${groupsId}-hidden`}>
            {GEAR_WORDS.hiddenHelp}
          </span>
        </div>
        <section className="gear-groups" aria-labelledby={groupsId}>
          <div className="field-head">
            <h3 id={groupsId} className="sub-title">
              {GEAR_WORDS.groups}
            </h3>
            <Tip text={GEAR_WORDS.fromPictures} />
          </div>
          {run.groups.map((g, i) => {
            const label = g.name || `${GEAR_WORDS.group} ${i + 1}`;
            const empty = problems.get(`group.${i}.things`);
            return (
              <fieldset
                key={g[KEY]}
                className="field group"
                data-invalid={empty ? true : undefined}
              >
                <legend>{label}</legend>
                <div className="item group-head">
                  <Line
                    field={`gear.group.${i}`}
                    label={GEAR_WORDS.groupName}
                    value={g.name}
                    problem={problems.get(`group.${i}`)}
                    commit={(words) =>
                      groups(run.groups.map((x, j) => (j === i ? { ...x, name: words } : x)))
                    }
                  />
                  <Tools
                    name={label}
                    n={i}
                    count={run.groups.length}
                    onMove={(by) => groups(moved(run.groups, i, by))}
                    onRemove={() => groups(run.groups.filter((_, j) => j !== i))}
                  />
                </div>
                <Things
                  field={`gear.group.${i}`}
                  list={label}
                  at={`group.${i}`}
                  things={g.things}
                  problems={problems}
                  onChange={(things) =>
                    groups(run.groups.map((x, j) => (j === i ? { ...x, things } : x)))
                  }
                />
                {empty ? (
                  <p className="field-error" role="alert">
                    {`${GEAR_WORDS.refused} ${empty}`}
                  </p>
                ) : null}
              </fieldset>
            );
          })}
          <AddButton onAdd={() => groups([...run.groups, newGroup()])}>
            <Icon name="plus" /> {GEAR_WORDS.addGroup}
          </AddButton>
        </section>
        <section className="gear-groups" aria-labelledby={pastId}>
          <h3 id={pastId} className="sub-title">
            {GEAR_WORDS.past}
          </h3>
          <Things
            field="gear.past"
            list={GEAR_WORDS.past}
            at="past"
            things={run.past}
            problems={problems}
            onChange={(past) => change({ ...run, past })}
          />
        </section>
      </form>
    </TypingContext.Provider>
  );
};
