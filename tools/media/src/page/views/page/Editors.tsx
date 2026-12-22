// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Page view's editors, each a dialog: a block's words, places, look, width and where it sits;
 * a section's title, words and the rule that picks its pictures; the intro; and the question a
 * section's delete asks when blocks sit in it. Saving makes one edit, kept at once and written to
 * the page at the next Sync.
 *
 * @module
 */

import type { At, Block, ItemRef, Rule, Section, Width } from "@markurtz/page-format/schema";
import { LOOKS } from "@markurtz/page-format/schema";
import {
  cloneElement,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  useId,
  useState,
} from "react";
import { blocksOf, type BlockSet, freeId, type SectionSet } from "../../../app/page/edits.ts";
import { Dialog } from "../../shared/Dialog.tsx";
import { usePicked } from "../../store/media.ts";
import { Segmented } from "./Bar.tsx";
import { type Editor, usePageView } from "./context.ts";
import {
  anyOn,
  atWords,
  BLOCK_NAMES,
  blockWords,
  LOOK_NAMES,
  onSite,
  refWords,
  ruleOfFilters,
  ruleWords,
} from "./model.ts";

/**
 * A field: its name over its box, a help line under it, and what is wrong with it. The box is
 * named and described by the ids given to it here.
 */
const Line = (props: {
  readonly label: string;
  readonly help?: string;
  readonly error?: string | undefined;
  readonly children: ReactElement<Record<string, unknown>>;
}) => {
  const id = useId();
  const described = [props.help && `${id}-help`, props.error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field" data-invalid={props.error ? true : undefined}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {cloneElement(props.children, {
        id,
        ...(described && { "aria-describedby": described }),
        ...(props.error && { "aria-invalid": true }),
      })}
      {props.help && (
        <small id={`${id}-help`} className="field-help">
          {props.help}
        </small>
      )}
      {props.error && (
        <small id={`${id}-error`} className="field-error">
          {props.error}
        </small>
      )}
    </div>
  );
};

/** An editor's dialog: its title, its form, and Save and Cancel at its foot. */
const EditorDialog = (props: {
  readonly label: string;
  readonly save: string;
  readonly onClose: () => void;
  readonly onSave: () => boolean;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly children?: ReactNode;
}) => {
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (props.onSave()) props.onClose();
  };
  return (
    <Dialog label={props.label} className="page-editor" onClose={props.onClose}>
      <form onSubmit={submit}>
        <h2>{props.label}</h2>
        <div className="page-editor-body">{props.children}</div>
        <div className="form-actions">
          <button type="button" className="btn btn--sm" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={props.danger ? "btn btn--sm btn--danger" : "btn btn--sm btn--primary"}
            disabled={props.disabled}
          >
            {props.save}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

/** The pictures selected that the site has, by their numbers (a client's photos by id). */
const useChosen = (): ItemRef[] => {
  const { page } = usePageView();
  const picked = usePicked();
  return [...page.pictures].flatMap(([ref, p]) => (onSite(ref) && picked.includes(p) ? [ref] : []));
};

/** A place named by hand as the form holds it: its name and its pin as typed. */
interface HandRow {
  readonly name: string;
  readonly lat: string;
  readonly lon: string;
}

/** Where a place block's places come from, as the form picks it. */
type Source = "page" | "nearby" | "section" | "hand";

/** Where a block sits, as the form picks it. */
type Where = "keep" | "before" | "after" | "time" | "start" | "end" | "lead";

/** A typed pin's number, when it is one and in its range. */
const coordOf = (text: string, max: number): number | undefined => {
  const n = Number(text.trim());
  return text.trim() && Number.isFinite(n) && Math.abs(n) <= max ? n : undefined;
};

/** The looks that draw a map, so each place needs its pin. */
const MAP_LOOKS: ReadonlySet<string> = new Set(["map-card", "route-map"]);

/** A hand-named place's problem, if it has one: a map look needs its pin. */
const rowProblem = (row: HandRow, look: string): string | undefined => {
  if (!row.name.trim()) return "Give each place a name.";
  if (!row.lat.trim() && !row.lon.trim())
    return MAP_LOOKS.has(look) ? "A map needs each place's pin." : undefined;
  if (coordOf(row.lat, 90) === undefined) return "Latitude is a number from -90 to 90.";
  if (coordOf(row.lon, 180) === undefined) return "Longitude is a number from -180 to 180.";
  return undefined;
};

/** The places a block names by hand, as the page writes them. */
const handPlaces = (rows: readonly HandRow[]) =>
  rows.map((r) => {
    const lat = coordOf(r.lat, 90);
    const lon = coordOf(r.lon, 180);
    return {
      name: r.name.trim(),
      ...(lat !== undefined && lon !== undefined && { pin: [lat, lon] as [number, number] }),
    };
  });

/** A block's editor: new, or one on the page. */
const BlockEditor = (props: {
  readonly editor: Extract<Editor, { kind: "block" | "new-block" }>;
  readonly onClose: () => void;
}) => {
  const { doc, page, pick } = usePageView();
  const chosen = useChosen();
  const picked = usePicked();
  // A picture the next Sync sends has no number yet: a block sits at its time until it has one.
  const fresh = !chosen.length && picked.length === 1 ? picked[0] : undefined;
  const { layout } = doc.now;
  const written = layout.flow === "written";
  const was = props.editor.kind === "block" ? props.editor.block : undefined;
  const type = was?.type ?? (props.editor.kind === "new-block" ? props.editor.type : "text");
  const name = BLOCK_NAMES[type];
  const given = was ? was.at : props.editor.kind === "new-block" ? props.editor.at : undefined;
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const sections = layout.sections;
  const placesWas = was?.type === "place" ? was.places : undefined;

  const [text, setText] = useState(was && "text" in was ? was.text : "");
  const [source, setSource] = useState<Source>(
    placesWas === undefined || placesWas === "page"
      ? "page"
      : placesWas === "nearby"
        ? "nearby"
        : Array.isArray(placesWas)
          ? "hand"
          : "section",
  );
  const [placeSection, setPlaceSection] = useState(
    placesWas && typeof placesWas === "object" && "section" in placesWas
      ? placesWas.section
      : (sections[0]?.id ?? ""),
  );
  const [rows, setRows] = useState<readonly HandRow[]>(
    Array.isArray(placesWas)
      ? placesWas.map((p) => ({
          name: p.name,
          lat: p.pin ? String(p.pin[0]) : "",
          lon: p.pin ? String(p.pin[1]) : "",
        }))
      : [{ name: "", lat: "", lon: "" }],
  );
  const [look, setLook] = useState<(typeof LOOKS)[number]>(
    was?.type === "place" ? was.look : "line",
  );
  const [width, setWidth] = useState(was?.width === undefined ? "default" : String(was.width));
  const [where, setWhere] = useState<Where>(
    given || was ? "keep" : written ? "lead" : one === undefined ? "time" : "after",
  );
  const [time, setTime] = useState(fresh?.facts.taken?.slice(0, 16).replace(" ", "T") ?? "");
  const [inSection, setInSection] = useState(sections[0]?.id ?? "");

  const names = (ref: ItemRef): string => refWords(ref, page.pictures);
  const atOf = (): At | undefined | "keep" => {
    switch (where) {
      case "keep":
        // A new block keeps the place it was opened for; one on the page stays where it is.
        return was ? "keep" : given;
      case "before":
        return { before: one as ItemRef };
      case "after":
        return { after: one as ItemRef };
      case "time":
        return { time };
      case "start":
        return { start: inSection };
      case "end":
        return { end: inSection };
      default:
        return undefined;
    }
  };

  const wordsProblem =
    (type === "text" || type === "note") && !text.trim() ? "Write something first." : undefined;
  const placeProblem =
    type !== "place"
      ? undefined
      : source === "hand"
        ? rows.map((r) => rowProblem(r, look)).find(Boolean)
        : source === "section" && !placeSection
          ? "The page has no section to take places from."
          : undefined;
  const whereProblem =
    (where === "before" || where === "after") && one === undefined
      ? "Select one picture on the site first."
      : where === "time" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time)
        ? "Pick a day and time."
        : (where === "start" || where === "end") && !inSection
          ? "The page has no section yet."
          : undefined;

  const save = (): boolean => {
    const at = atOf();
    const places =
      source === "page"
        ? ("page" as const)
        : source === "nearby"
          ? ("nearby" as const)
          : source === "section"
            ? { section: placeSection }
            : handPlaces(rows);
    const w = width === "default" ? undefined : (Number(width) as Width);
    if (!was) {
      const stem = type === "place" ? "place" : type;
      const words = type === "place" ? (source === "hand" ? (rows[0]?.name ?? "") : "") : text;
      const id = freeId(layout, stem, words.split(/\s+/).slice(0, 4).join(" "));
      const base = { id, ...(w && { width: w }), ...(at && at !== "keep" && { at }) };
      const block: Block =
        type === "place"
          ? { ...base, type: "place", places, look }
          : { ...base, type: type as "text" | "note", text: text.trim() };
      const placed = at && at !== "keep" ? ` ${atWords(at, names)}` : "";
      const ok = doc.edit({ op: "add-block", title: `Add ${name.toLowerCase()}${placed}`, block });
      if (ok) pick(id);
      return ok;
    }
    const set: { -readonly [K in keyof BlockSet]: BlockSet[K] } = {};
    if ((type === "text" || type === "note") && "text" in was && text.trim() !== was.text)
      set.text = text.trim();
    if (was.type === "place") {
      if (JSON.stringify(places) !== JSON.stringify(was.places)) set.places = places;
      if (look !== was.look) set.look = look;
    }
    if (w !== was.width) set.width = w ?? null;
    if (at !== "keep") set.at = at ?? null;
    if (!Object.keys(set).length) return true;
    return doc.edit({
      op: "block",
      title: `Edit ${name.toLowerCase()} "${blockWords(was)}"`,
      id: was.id,
      set,
    });
  };

  const whereOptions: readonly (readonly [Where, string])[] = written
    ? [
        ...(given || was ? [["keep", "Where it is"] as const] : []),
        ["lead", "Before the sections"],
        ["end", "In a section"],
      ]
    : [
        ...(given || was
          ? [["keep", given ? `Where it is (${atWords(given, names)})` : "Where it is"] as const]
          : []),
        ["after", "After the picture selected"],
        ["before", "Before the picture selected"],
        ["time", "At a time"],
        ["start", "At a section's start"],
        ["end", "At a section's end"],
      ];

  return (
    <EditorDialog
      label={was ? `Edit ${name.toLowerCase()}` : `Add ${name.toLowerCase()}`}
      save={was ? "Save" : "Add"}
      onClose={props.onClose}
      onSave={save}
      disabled={Boolean(wordsProblem ?? placeProblem ?? whereProblem)}
    >
      {(type === "text" || type === "note") && (
        <Line
          label={type === "note" ? "Note" : "Words"}
          help="Markdown: *italic*, **bold**, [links](https://…). A blank line starts a new paragraph."
          error={text ? wordsProblem : undefined}
        >
          <textarea
            rows={type === "note" ? 4 : 8}
            value={text}
            // The dialog opens to write: its first box takes the keys.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={(e) => setText(e.target.value)}
          />
        </Line>
      )}
      {type === "place" && (
        <>
          <Line label="Places">
            <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
              <option value="page">Every place of the page</option>
              <option value="nearby">The places of the pictures around it</option>
              <option value="section" disabled={!sections.length}>
                A section's places
              </option>
              <option value="hand">Named by hand</option>
            </select>
          </Line>
          {source === "section" && (
            <Line label="Section">
              <select value={placeSection} onChange={(e) => setPlaceSection(e.target.value)}>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title ?? s.id}
                  </option>
                ))}
              </select>
            </Line>
          )}
          {source === "hand" && (
            <fieldset className="page-hand">
              <legend>Places, in order: two or more make a route</legend>
              {rows.map((row, i) => {
                const change = (patch: Partial<HandRow>): void =>
                  setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
                return (
                  // Rows are edited in place; their order is what they are.
                  // oxlint-disable-next-line react/no-array-index-key
                  <div key={i} className="page-hand-row">
                    <input
                      aria-label={`Place ${i + 1}: name`}
                      placeholder="Town"
                      value={row.name}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                    <input
                      aria-label={`Place ${i + 1}: latitude`}
                      placeholder="Latitude"
                      inputMode="decimal"
                      value={row.lat}
                      onChange={(e) => change({ lat: e.target.value })}
                    />
                    <input
                      aria-label={`Place ${i + 1}: longitude`}
                      placeholder="Longitude"
                      inputMode="decimal"
                      value={row.lon}
                      onChange={(e) => change({ lon: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn--sm"
                      aria-label={`Take place ${i + 1} out`}
                      disabled={rows.length === 1}
                      onClick={() => setRows(rows.filter((_r, j) => j !== i))}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setRows([...rows, { name: "", lat: "", lon: "" }])}
              >
                Add a place
              </button>
              {placeProblem && <small className="field-error">{placeProblem}</small>}
              <small className="field-help">
                Town level only. A map look needs each place's pin; the others show a place by name.
              </small>
            </fieldset>
          )}
          <Line label="Look">
            <select
              value={look}
              onChange={(e) => setLook(e.target.value as (typeof LOOKS)[number])}
            >
              {LOOKS.map((l) => (
                <option key={l} value={l}>
                  {LOOK_NAMES[l]}
                </option>
              ))}
            </select>
          </Line>
        </>
      )}
      <div className="field">
        <span className="field-label">Width</span>
        <Segmented
          small
          label="Width"
          value={width}
          options={[
            ["default", type === "media" ? "Default (1)" : "Default (3)"],
            ["1", "1 column"],
            ["2", "2 columns"],
            ["3", "3 columns"],
          ]}
          onPick={setWidth}
        />
        <small className="field-help">On a phone every block takes the full width.</small>
      </div>
      <Line
        label="Where"
        error={whereProblem}
        help={
          written
            ? "A written page shows its blocks in the order they are written."
            : fresh
              ? "The picture selected isn't on the site yet, so nothing can sit beside it until a Sync sends it. At its time, the block lands next to it."
              : "Next to a picture it follows the picture through every sort and filter."
        }
      >
        <select value={where} onChange={(e) => setWhere(e.target.value as Where)}>
          {whereOptions.map(([v, w]) => (
            <option key={v} value={v}>
              {w}
            </option>
          ))}
        </select>
      </Line>
      {where === "time" && (
        <Line label="Day and time" help="The page's local time, as the pictures were taken.">
          <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
        </Line>
      )}
      {(where === "start" || where === "end") && (
        <Line label="Section">
          <select value={inSection} onChange={(e) => setInSection(e.target.value)}>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title ?? s.id}
              </option>
            ))}
          </select>
        </Line>
      )}
    </EditorDialog>
  );
};

/** A day as the rule's From and To take it, from a box's value. */
const dayOf = (rule: Rule | undefined, end: "from" | "to"): string =>
  (rule?.[end] ?? "").slice(0, 10);

/** A section's editor: new, or one on the page. */
const SectionEditor = (props: {
  readonly editor: Extract<Editor, { kind: "section" | "new-section" }>;
  readonly onClose: () => void;
}) => {
  const { doc, finding, pick } = usePageView();
  const chosen = useChosen();
  const { layout } = doc.now;
  const written = layout.flow === "written";
  const was = props.editor.kind === "section" ? props.editor.section : undefined;
  const first =
    was?.rule ??
    (props.editor.kind === "new-section"
      ? (props.editor.rule ??
        (props.editor.from === "filter" ? ruleOfFilters(finding.filters) : undefined))
      : undefined);
  const [title, setTitle] = useState(was?.title ?? "");
  const [text, setText] = useState(was?.text ?? "");
  const [rule, setRule] = useState<Rule | undefined>(first);
  const setDay = (end: "from" | "to", day: string): void => {
    const { [end]: _gone, ...rest } = rule ?? {};
    const next = { ...rest, ...(day && { [end]: day }) } as Rule;
    setRule(Object.keys(next).length ? next : undefined);
  };
  const problem = written
    ? undefined
    : rule
      ? undefined
      : "A section on a page laid out by time needs a rule to pick its pictures.";

  const save = (): boolean => {
    const name = title.trim();
    if (!was) {
      const id = freeId(layout, "section", name);
      const section: Section = {
        id,
        ...(name && { title: name }),
        ...(text.trim() && { text: text.trim() }),
        ...(!written && rule && { rule }),
      };
      const ok = doc.edit({
        op: "add-section",
        title: `Add section "${name || id}"`,
        section,
        // A time page's sections take their pictures in list order: a new one goes first.
        ...(written ? {} : { index: 0 }),
      });
      if (ok) pick(id);
      return ok;
    }
    const set: { -readonly [K in keyof SectionSet]: SectionSet[K] } = {};
    if (name !== (was.title ?? "")) set.title = name || null;
    if (text.trim() !== (was.text ?? "")) set.text = text.trim() || null;
    if (!written && JSON.stringify(rule) !== JSON.stringify(was.rule)) set.rule = rule ?? null;
    if (!Object.keys(set).length) return true;
    return doc.edit({
      op: "section",
      title: `Edit section "${name || was.id}"`,
      id: was.id,
      set,
    });
  };

  return (
    <EditorDialog
      label={was ? "Edit section" : "Add section"}
      save={was ? "Save" : "Add"}
      onClose={props.onClose}
      onSave={save}
      disabled={Boolean(problem)}
    >
      <Line label="Title" help="Optional. Its row on the rail shows the days it spans.">
        <input
          value={title}
          // The dialog opens to write: its first box takes the keys.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
        />
      </Line>
      <Line label="Words" help="Optional, in Markdown. They show under the title.">
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </Line>
      {!written && (
        <fieldset className="page-rule-edit">
          <legend>Pictures it holds</legend>
          <p className="page-rule-words">{ruleWords(rule)}</p>
          <div className="page-rule-days">
            <Line label="From">
              <input
                type="date"
                value={dayOf(rule, "from")}
                onChange={(e) => setDay("from", e.target.value)}
              />
            </Line>
            <Line label="To">
              <input
                type="date"
                value={dayOf(rule, "to")}
                onChange={(e) => setDay("to", e.target.value)}
              />
            </Line>
          </div>
          <div className="page-rule-tools">
            <button
              type="button"
              className="btn btn--sm"
              disabled={!anyOn(finding.filters)}
              onClick={() => setRule(ruleOfFilters(finding.filters))}
            >
              Use the filter
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={!chosen.length}
              onClick={() => setRule({ items: chosen })}
            >
              Use the selection
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={!rule}
              onClick={() => setRule(undefined)}
            >
              Clear
            </button>
          </div>
          {problem && <small className="field-error">{problem}</small>}
          <small className="field-help">
            Sections pick pictures in list order: a picture goes to the first section whose rule it
            matches.
          </small>
        </fieldset>
      )}
    </EditorDialog>
  );
};

/** The intro's editor. */
const IntroEditor = (props: { readonly onClose: () => void }) => {
  const { doc } = usePageView();
  const was = doc.now.layout.intro ?? "";
  const [text, setText] = useState(was);
  return (
    <EditorDialog
      label="Intro"
      save="Save"
      onClose={props.onClose}
      onSave={() =>
        text.trim() === was.trim() ||
        doc.edit({
          op: "intro",
          title: text.trim() ? "Edit intro" : "Take out the intro",
          text: text.trim() || null,
        })
      }
    >
      <Line label="Intro" help="Markdown, under the top. Leave it empty for none.">
        <textarea
          rows={8}
          value={text}
          // The dialog opens to write: its first box takes the keys.
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
      </Line>
    </EditorDialog>
  );
};

/** What a section's delete asks when blocks sit in it. */
const RemoveSection = (props: { readonly section: Section; readonly onClose: () => void }) => {
  const { doc, pick } = usePageView();
  const { section } = props;
  const blocks = blocksOf(doc.now.layout, section.id);
  const name = section.title ?? section.id;
  return (
    <EditorDialog
      label={`Delete section "${name}"`}
      save={`Delete it and its ${blocks.length === 1 ? "block" : `${blocks.length} blocks`}`}
      danger
      onClose={props.onClose}
      onSave={() => {
        pick(undefined);
        return doc.edit({
          op: "remove-section",
          title: `Delete section "${name}"`,
          id: section.id,
        });
      }}
    >
      <p>These blocks sit in it, and go with it:</p>
      <ul className="page-gone-blocks">
        {blocks.map((b) => (
          <li key={b.id}>
            {BLOCK_NAMES[b.type]}: {blockWords(b)}
          </li>
        ))}
      </ul>
      <p className="muted">Its pictures stay on the page, in their days.</p>
    </EditorDialog>
  );
};

/** The editor open, if one is. */
export const Editors = (props: {
  readonly editor: Editor | undefined;
  readonly onClose: () => void;
}) => {
  const { editor, onClose } = props;
  if (!editor) return null;
  switch (editor.kind) {
    case "block":
    case "new-block":
      return <BlockEditor editor={editor} onClose={onClose} />;
    case "section":
    case "new-section":
      return <SectionEditor editor={editor} onClose={onClose} />;
    case "intro":
      return <IntroEditor onClose={onClose} />;
    default:
      return <RemoveSection section={editor.section} onClose={onClose} />;
  }
};
