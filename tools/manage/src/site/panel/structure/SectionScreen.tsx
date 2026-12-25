// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A section's screen on a page with pictures: its title and how its pictures sit (Grid, Row, Wide
 * or Map); the rule it takes them by, as chips, with a rule added from what the pictures hold
 * (their days, places and tags, each with its count); how many match and how many an earlier
 * section took first; the words, notes and maps in it; and its pictures, by time. Pick by hand
 * ticks pictures in or out on top of the rule.
 *
 * Every change is written into page.yaml at once; the site beside the panel is the preview.
 *
 * @module
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ruleMatches } from "@markurtz/content/compose";
import { spanOf } from "@markurtz/content/rows";
import type { Rule, SectionLook } from "@markurtz/content/schema";
import { allLevels, publicPaths, tagLeaf } from "@markurtz/media-contract/tags";
import type { Picture } from "../../../app/albums/types.ts";
import { Typed, TypingContext } from "../fields/typed.tsx";
import { useDock } from "../kit/dock.ts";
import { Icon, type IconName } from "../kit/icons.tsx";
import { Add, Chip, Group, Row, Seg, Tip } from "../kit/parts.tsx";
import { nameOf, thumbOf } from "../pictures/model.ts";
import { PictureWorkspace } from "../pictures.tsx";
import type { EditorProps } from "../registry.ts";
import { rowWords } from "../words.ts";
import { RowActions, rowData } from "./editors.tsx";
import { bodyIndex, bodyOf, kindOfPage } from "./PageRows.tsx";
import { focusBack, keepFocus, useFocusBack, useKept } from "./kept.ts";
import { usePagePictures } from "./SectionCards.tsx";
import { Unsent } from "./Unsent.tsx";
import {
  chipsOf,
  itemOf,
  albumOfPage,
  pickOf,
  picksUnsent,
  refOf,
  sectionNamesOf,
  sectionOfPicture,
  type RuleChip,
  sectionsOf,
  shortWhen,
  tookOf,
} from "./sections.ts";
import { coversOf, coversKept } from "./TopScreen.tsx";
import { SECTION_SCREEN as W } from "./words.ts";

/** The looks a section offers, in order. */
const LOOKS: readonly { value: SectionLook; label: string; icon: IconName }[] = [
  { value: "grid", label: W.grid, icon: "grid" },
  { value: "row", label: W.row, icon: "columns" },
  { value: "wide", label: W.wide, icon: "image" },
  { value: "map", label: W.map, icon: "map" },
];

/** The kinds of rule a section adds. */
type Adding = "day" | "place" | "tag";

/** A value the pictures hold, with how many hold it. */
interface Counted {
  readonly value: string;
  readonly words: string;
  readonly count: number;
}

/** Values counted across pictures, most first, then by name. */
const counted = (values: readonly { value: string; words: string }[]): Counted[] => {
  const by = new Map<string, Counted>();
  for (const v of values) {
    const was = by.get(v.value);
    by.set(v.value, { ...v, count: (was?.count ?? 0) + 1 });
  }
  return [...by.values()].toSorted((a, b) => b.count - a.count || a.words.localeCompare(b.words));
};

/** The days the pictures were taken on, oldest first. */
export const daysOf = (pictures: readonly Picture[]): Counted[] =>
  counted(
    pictures.flatMap((p) => {
      const day = p.facts.taken?.slice(0, 10);
      return day ? [{ value: day, words: shortWhen(day) }] : [];
    }),
  ).toSorted((a, b) => a.value.localeCompare(b.value));

/** The towns, states and countries the pictures were taken in. */
export const placesOf = (pictures: readonly Picture[]): Counted[] =>
  counted(
    pictures.flatMap((p) =>
      [p.facts.town, p.facts.state, p.facts.country].flatMap((v) =>
        v ? [{ value: v, words: v }] : [],
      ),
    ),
  );

/** The tags the pictures carry, every level, as `group:path`. */
export const tagsOf = (pictures: readonly Picture[]): Counted[] =>
  counted(
    pictures.flatMap((p) =>
      (["who", "what", "scene"] as const).flatMap((g) =>
        allLevels(publicPaths(p.facts[g])).map((t) => ({ value: `${g}:${t}`, words: tagLeaf(t) })),
      ),
    ),
  );

/** Closes a box on Escape pressed inside it, before the panel's own Escape steps back a screen. */
const useEscape = (box: { readonly current: HTMLElement | null }, close: () => void): void => {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  });
};

/** The rule with one chip's part taken off. */
export const withoutChip = (rule: Rule, chip: RuleChip): Record<string, unknown> => {
  if (chip.key === "from") {
    const { from: _f, to: _t, ...rest } = rule;
    return rest;
  }
  const value = rule[chip.key];
  if (Array.isArray(value) && chip.value !== undefined) {
    const left = (value as string[]).filter((v) => v !== chip.value);
    const { [chip.key]: _, ...rest } = rule;
    return left.length ? { ...rest, [chip.key]: left } : rest;
  }
  const { [chip.key]: _, ...rest } = rule;
  return rest;
};

/** The rule's keys as the section's row writes them, each set or taken out. */
const ruleEdits = (n: number, was: Rule, now: Record<string, unknown>) =>
  [...new Set([...Object.keys(was), ...Object.keys(now)])].map((key) => ({
    path: ["body", n, key],
    value: now[key],
  }));

/** A value to pick, with its count, as a small button. */
const Pick = ({ c, onPick }: { readonly c: Counted; readonly onPick: () => void }) => (
  <button type="button" className="k-pick" onClick={onPick} title={c.value}>
    <span>{c.words}</span>
    <span className="k-pick-n">{c.count}</span>
  </button>
);

/** Adds a part to the rule: a day or a span, a place, or a tag, picked from the pictures. */
const AddRule = ({
  pictures,
  onAdd,
  onClose,
}: {
  readonly pictures: readonly Picture[];
  readonly onAdd: (part: Record<string, unknown>) => void;
  readonly onClose: () => void;
}) => {
  const id = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  const [adding, setAdding] = useState<Adding>("day");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input:checked")?.focus();
  }, []);
  useEscape(box, onClose);
  const values =
    adding === "day"
      ? daysOf(pictures)
      : adding === "place"
        ? placesOf(pictures)
        : tagsOf(pictures);
  return (
    <fieldset className="k-add-rule" ref={box} aria-label={W.addRule}>
      <div className="k-add-rule-head">
        <Seg
          label={W.addRule}
          options={[
            { value: "day", label: W.addDay, icon: "clock" },
            { value: "place", label: W.addPlace, icon: "pin" },
            { value: "tag", label: W.addTag, icon: "tag" },
          ]}
          value={adding}
          onChange={setAdding}
        />
        <button
          type="button"
          className="k-icon-button"
          aria-label={W.close}
          title={W.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {values.length ? (
        <div className="k-picks">
          {values.map((c) => (
            <Pick
              key={c.value}
              c={c}
              onPick={() => {
                if (adding === "day") onAdd({ from: c.value, to: c.value });
                else if (adding === "place") onAdd({ places: [c.value] });
                else {
                  const [group, path] = c.value.split(/:(.*)/s) as [string, string];
                  onAdd({ [group]: [path] });
                }
              }}
            />
          ))}
        </div>
      ) : (
        <p className="quiet">{W.nothingToPick}</p>
      )}
      {adding === "day" ? (
        <form
          className="k-day-span"
          onSubmit={(e) => {
            e.preventDefault();
            if (from.trim() || to.trim())
              onAdd({
                ...(from.trim() && { from: from.trim() }),
                ...(to.trim() && { to: to.trim() }),
              });
          }}
        >
          <label htmlFor={`${id}-from`}>{W.from}</label>
          <input
            id={`${id}-from`}
            value={from}
            placeholder="2024-12-24"
            onChange={(e) => setFrom(e.target.value)}
          />
          <label htmlFor={`${id}-to`}>{W.to}</label>
          <input
            id={`${id}-to`}
            value={to}
            placeholder="2024-12-25T18:00"
            onChange={(e) => setTo(e.target.value)}
          />
          <button type="submit" className="pill">
            {W.addSpan}
          </button>
        </form>
      ) : null}
    </fieldset>
  );
};

/** A picture's time, short: `Dec 24 09:12`. */
const timeOf = (p: Picture): string =>
  p.facts.taken ? shortWhen(p.facts.taken.slice(0, 16).replace(" ", "T")) : "";

/** A picture's place, in words: its town, else its state or country. */
const placeWords = (p: Picture): string => p.facts.town ?? p.facts.state ?? p.facts.country ?? "";

/**
 * The section's pictures, by time: a compact row each at Panel, a table at Wide and Full. Picking
 * by hand, Everything else's pictures join them, each with a tick: ticked are in the section.
 */
const Pictures = ({
  shown,
  picking,
  isIn,
  unsent,
  byRule,
  onTick,
}: {
  readonly shown: readonly Picture[];
  readonly picking: boolean;
  readonly isIn: (p: Picture) => boolean;
  /** Whether a picture not sent yet can be picked, by its fingerprint. */
  readonly unsent: boolean;
  readonly byRule: (p: Picture) => boolean;
  readonly onTick: (p: Picture, on: boolean) => void;
}) => {
  const dock = useDock();
  const sorted = shown.toSorted((a, b) =>
    (a.facts.taken ?? "\uffff").localeCompare(b.facts.taken ?? "\uffff"),
  );
  if (sorted.length === 0) return <p className="quiet">{W.noPictures}</p>;
  return (
    <ul className="k-pics" data-dock={dock} aria-label={W.itsPictures}>
      {sorted.map((p) => {
        const src = thumbOf(p);
        const name = nameOf(p);
        const ref = pickOf(p, unsent);
        const ruled = byRule(p);
        const why = ruled ? W.byRule : ref === undefined ? W.notOnSite : undefined;
        return (
          <li key={p.id} className={isIn(p) ? "k-pic" : "k-pic out"}>
            {picking ? (
              <input
                type="checkbox"
                aria-label={W.pickOne(name)}
                checked={isIn(p)}
                disabled={why !== undefined}
                title={why}
                onChange={(e) => onTick(p, e.target.checked)}
              />
            ) : null}
            {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span />}
            <span className="k-pic-name">
              {name}
              {refOf(p) === undefined ? <Unsent words={W.unsent} /> : null}
            </span>
            <span className="k-pic-time">{timeOf(p)}</span>
            <span className="k-pic-place">{placeWords(p)}</span>
            <span className="k-pic-words">{p.facts.alt ?? p.facts.caption ?? ""}</span>
          </li>
        );
      })}
    </ul>
  );
};

/** What the section holds besides its pictures: its words, notes and maps, each opening its screen. */
const Inside = (props: EditorProps & { readonly sectionId: string | undefined }) => {
  const { page, row, save, go, sectionId } = props;
  const n = bodyIndex(row.id) as number;
  const [words, setWords] = useState<"text" | "note" | "map">();
  const wordsBox = useRef<HTMLFormElement>(null);
  useEscape(wordsBox, () => setWords(undefined));
  // Opened from Add, the box takes the keys: its words to type, or its choice for a map.
  const opened = words !== undefined;
  useEffect(() => {
    if (opened) wordsBox.current?.querySelector<HTMLElement>("textarea, input:checked")?.focus();
  }, [opened]);
  const [typed, setTyped] = useState("");
  const id = useId();
  const under = page.rows.filter((r) => r.under === row.id);
  const end = n + spanOf(bodyOf(page), n);
  const insert = (value: Record<string, unknown>): void => {
    save([{ path: ["body", end], insert: [value] }]);
    go?.({ name: "row", row: `body.${end}` });
  };
  return (
    <Group
      label={W.inside}
      action={words ? undefined : <Add label={W.addInside} onClick={() => setWords("text")} />}
    >
      {under.length ? (
        <div className="k-rows">
          {under.map((r) => {
            const w = rowWords(r);
            return (
              <Row
                key={r.id}
                icon={r.kind === "note" ? "note" : r.kind === "place" ? "map" : "text"}
                label={w.name}
                preview={w.detail}
                onOpen={() => go?.({ name: "row", row: r.id })}
                sub
              />
            );
          })}
        </div>
      ) : null}
      {words ? (
        <form
          ref={wordsBox}
          className="k-add-words"
          onSubmit={(e) => {
            e.preventDefault();
            if (words === "map" && sectionId)
              insert({ place: { section: sectionId }, look: "route-map" });
            else if (words !== "map" && typed.trim()) insert({ [words]: typed.trim() });
            else return;
            setWords(undefined);
            setTyped("");
          }}
        >
          <Seg
            label={W.addInside}
            options={[
              { value: "text", label: W.words, icon: "text" },
              { value: "note", label: W.note, icon: "note" },
              ...(sectionId ? [{ value: "map" as const, label: W.map, icon: "map" as const }] : []),
            ]}
            value={words}
            onChange={setWords}
          />
          {words === "map" ? (
            <p className="quiet">{W.mapSays}</p>
          ) : (
            <>
              <label htmlFor={id} className="vh">
                {words === "note" ? W.note : W.words}
              </label>
              <textarea id={id} rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} />
            </>
          )}
          <div className="k-add-words-do">
            <button type="submit" className="pill" disabled={words !== "map" && !typed.trim()}>
              {W.addIt}
            </button>
            <button type="button" className="pill" onClick={() => setWords(undefined)}>
              {W.cancel}
            </button>
          </div>
        </form>
      ) : null}
      {!under.length && !words ? <p className="quiet">{W.nothingInside}</p> : null}
    </Group>
  );
};

/**
 * A section's pictures in the workspace's List view, sorted by time, with every view's tools. The
 * workspace reads the pictures itself: the section's are those it takes, by id, one a line.
 */
const SectionList = ({ ids, ...props }: EditorProps & { readonly ids: string }) => {
  const { page, save, inner } = props;
  // Kept by the ids it holds, so the workspace sorts its pictures again only as they change.
  const only = useMemo(() => {
    const these = new Set(ids.split("\n"));
    return (p: Picture): boolean => these.has(p.id);
  }, [ids]);
  return (
    <PictureWorkspace
      album={albumOfPage(page)}
      stamp={page.stamp}
      covers={coversOf(page.doc).filter((c): c is number => typeof c === "number")}
      onCover={(numbers) => {
        // A cover not sent yet, which the workspace doesn't list, stays a cover.
        const next = coversKept(coversOf(page.doc), numbers);
        save([next.length ? { path: ["covers"], value: next } : { path: ["covers"] }]);
      }}
      bare
      view="list"
      only={only}
      sectionOf={sectionOfPicture(page)}
      sections={sectionNamesOf(page)}
      {...(page.address ? { address: page.address } : {})}
      {...(inner ? { inner } : {})}
    />
  );
};

/** A section's screen on a page with pictures. */
export const SectionScreen = (props: EditorProps) => {
  const { page, row, save, typing, onTyping } = props;
  const n = bodyIndex(row.id) as number;
  const data = rowData(props);
  const written = kindOfPage(page)?.shape.flow === "written";
  const section = sectionsOf(page).find((s) => s.n === n);
  const rule: Rule = section?.rule ?? {};
  const pictures = usePagePictures(page);
  const took = pictures ? tookOf(page, pictures) : undefined;
  const mine = took?.sections.get(n);
  const [adding, setAdding] = useKept(`${page.address}#${row.id}:adding`, false);
  const [picking, setPicking] = useKept(`${page.address}#${row.id}:picking`, false);
  const titleId = useId();
  // Adding a rule or taking one off hands the focus to Add a rule, across the reload too.
  const toAdd = `${page.address}#${row.id}:add-rule`;
  const addBox = useFocusBack<HTMLSpanElement>(toAdd);
  const writeRule = (now: Record<string, unknown>): void => save(ruleEdits(n, rule, now));
  const items = rule.items ?? [];
  const inSection = new Set(mine?.pictures ?? []);
  const { items: _, ...parts } = rule;
  // A picture the rule's other parts take stays in: only a pick can be ticked out.
  const byRule = (p: Picture): boolean =>
    Object.keys(parts).length > 0 && ruleMatches(parts, itemOf(p));
  // A picture on the site is picked by its number or id; on an album or a project, one not sent
  // yet by its fingerprint, which takes its number once it is sent.
  const unsent = picksUnsent(page);
  const tick = (p: Picture, on: boolean): void => {
    const ref = pickOf(p, unsent) as number | string;
    const next = on ? [...items, ref] : items.filter((r) => r !== ref);
    writeRule({ ...rule, items: next.length ? next : undefined });
  };
  const chips = chipsOf(section?.rule);
  const look = (typeof data["look"] === "string" ? data["look"] : "grid") as SectionLook;
  return (
    <TypingContext value={{ typing, onTyping }}>
      <div className="k-section-screen">
        <div className="k-cols">
          <div className="field">
            <label htmlFor={titleId}>{W.title}</label>
            <Typed
              id={titleId}
              field="section"
              value={typeof data["section"] === "string" ? data["section"] : ""}
              commit={(words) =>
                words.trim() && save([{ path: ["body", n, "section"], value: words }])
              }
            />
          </div>
          <div className="field">
            <span className="k-field-label">
              {W.layout}
              <Tip text={W.layoutTip} />
            </span>
            <Seg
              label={W.layout}
              options={LOOKS}
              value={look}
              onChange={(v) =>
                save([{ path: ["body", n, "look"], value: v === "grid" ? undefined : v }])
              }
            />
          </div>
        </div>
        <Group
          label={W.takes}
          action={
            written || adding ? undefined : (
              <span ref={addBox}>
                <Add label={W.addRule} onClick={() => setAdding(true)} />
              </span>
            )
          }
        >
          <div className="k-rule">
            {chips.map((c) => (
              <Chip
                key={`${c.key}:${c.value ?? ""}`}
                icon={c.icon}
                title={c.title}
                on
                onRemove={() => {
                  focusBack(toAdd, addBox.current);
                  writeRule(withoutChip(rule, c));
                }}
              >
                {c.words}
              </Chip>
            ))}
            {chips.length === 0 ? (
              <span className="quiet">{written ? W.picksOnly : W.noRule}</span>
            ) : null}
          </div>
          {adding && pictures ? (
            <AddRule
              pictures={pictures}
              onAdd={(part) => {
                const merged: Record<string, unknown> = { ...rule };
                for (const [k, v] of Object.entries(part))
                  merged[k] =
                    Array.isArray(v) && Array.isArray(merged[k])
                      ? [...new Set([...(merged[k] as unknown[]), ...v])]
                      : v;
                keepFocus(toAdd);
                writeRule(merged);
                setAdding(false);
              }}
              onClose={() => {
                keepFocus(toAdd);
                setAdding(false);
              }}
            />
          ) : null}
          {mine ? (
            <p className="k-count">
              <span className="k-count-n">{W.matched(mine.match)}</span>
              {mine.earlier ? <span className="k-count-n">{W.earlier(mine.earlier)}</span> : null}
              <Tip text={W.firstMatch} />
            </p>
          ) : null}
        </Group>
        <Inside {...props} sectionId={section?.id} />
        <Group
          label={mine ? `${W.itsPictures} · ${mine.pictures.length}` : W.itsPictures}
          action={
            <Add
              label={picking ? W.donePicking : W.pickByHand}
              icon={picking ? "check" : "plus"}
              onClick={() => setPicking(!picking)}
            />
          }
        >
          {took && mine && !picking ? (
            <SectionList {...props} ids={mine.pictures.map((p) => p.id).join("\n")} />
          ) : took && mine ? (
            <Pictures
              shown={[...mine.pictures, ...took.rest]}
              picking={picking}
              isIn={(p) => inSection.has(p)}
              unsent={unsent}
              byRule={byRule}
              onTick={tick}
            />
          ) : (
            <p className="quiet">{W.reading}</p>
          )}
        </Group>
        <RowActions {...props} still={kindOfPage(page)?.shape.flow === "time"} />
      </div>
    </TypingContext>
  );
};
