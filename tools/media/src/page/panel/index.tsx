// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column. With pictures selected: what needs attention in them, each kind with the fix
 * beside it; their unsaved edits, each with the value before and after and an undo, with Save
 * edits and Discard; suggestions to accept or dismiss; then their values, section by section,
 * each with where it came from. One picture shows its own; many show a value they share as it is,
 * and a value that differs as one line (how many values, how many not set) with Show values.
 * Editing a value sets it on every picture selected and collects it as an unsaved edit; nothing
 * is written until Save edits. With nothing selected, the album overview.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { RELEASES } from "@markurtz/media-contract/tags";
import { answer, api, type FactValue, type Picture } from "../api.ts";
import { MarkDetail, SaveEdits, useCollect, useKept } from "../changes/index.tsx";
import {
  applied,
  conflictsOf,
  factName,
  type Origin,
  setChange,
  type TagFact,
  tagChange,
  tagOf,
  tagsIn,
  textOf,
  valueOf,
} from "../changes/model.ts";
import { dayText, label } from "../model.ts";
import { colorLines, notesOf } from "../filters/range.ts";
import { AlbumOverview } from "../inview/index.tsx";
import { SourceMark, StatusMark } from "../shared/marks.tsx";
import { Section } from "../shared/Section.tsx";
import { zoneInUse, zoneLabel } from "../shared/zone.ts";
import { pictureThumb } from "../shared/Tile.tsx";
import { PlaceDrawer } from "../places/index.tsx";
import { TimeDrawer } from "../time/index.tsx";
import { PaintTags, QuickTags, TagBox } from "../tags/index.tsx";
import { PictureActions } from "../tools/PictureActions.tsx";
import { IconButton, Truncate } from "../shared/Tip.tsx";
import { nameOf, usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { asEdited, type Fix, rowsOf } from "./attention.ts";
import {
  AttentionRows,
  ChangedSince,
  EditRows,
  type OnFix,
  SuggestionRows,
  DiscardEdits,
  useEditRows,
} from "./Attention.tsx";
import { StateCounts, StateLine } from "./States.tsx";
import "./panel.css";

/** A file's own name, without the folders it sits in. */
const leafOf = (name: string): string => name.slice(name.lastIndexOf("/") + 1);

/** The folders a file sits in under its album folder, if any. */
const folderOf = (name: string): string => name.slice(0, Math.max(0, name.lastIndexOf("/")));

/** A picked picture with its values as the changes leave them, and where each came from. */
interface Seen {
  readonly picture: Picture;
  readonly values: Readonly<Record<string, FactValue>>;
  readonly origins: Readonly<Record<string, Origin>>;
}

/** A picture's value of a fact, as seen. */
const seenValue = (s: Seen, fact: string): FactValue =>
  fact in s.values ? s.values[fact] : valueOf(s.picture.facts, fact);

/** Where a seen value came from. */
const originOf = (s: Seen, fact: string): Origin => s.origins[fact] ?? { source: "file" };

/** The marks that say more than "from the file", most telling first. */
const RANK = { changed: 0, suggested: 1, saved: 2, file: 3 } as const;

/** The mark a fact shows for the pictures: the one picture's, or the most telling of many. */
const markOf = (seen: readonly Seen[], fact: string): Origin =>
  seen
    .map((s) => originOf(s, fact))
    .reduce((a, b) => (RANK[b.source] < RANK[a.source] ? b : a), { source: "file" } as Origin);

/** Each different value among the pictures, with the pictures that have it. */
const valuesOf = (seen: readonly Seen[], fact: string): [string, Picture[]][] => {
  const by = new Map<string, Picture[]>();
  for (const s of seen) {
    const text = textOf(seenValue(s, fact));
    by.set(text, [...(by.get(text) ?? []), s.picture]);
  }
  return [...by];
};

/** A value's mark: one picture's opens what it came from; many's only says. */
const Mark = (props: {
  readonly seen: readonly Seen[];
  readonly fact: string;
  readonly onOpen: () => void;
}) => {
  const origin = markOf(props.seen, props.fact);
  return (
    <SourceMark
      source={origin.source}
      reason={origin.reason}
      site={props.seen.every((s) => s.picture.where === "cloud")}
      onOpen={props.seen.length === 1 ? props.onOpen : undefined}
    />
  );
};

/** What a mark opens, under its value: for one picture. */
const Detail = (props: {
  readonly seen: readonly Seen[];
  readonly fact: string;
  readonly onClose: () => void;
}) => {
  const one = props.seen[0] as Seen;
  return (
    <MarkDetail
      picture={one.picture}
      fact={props.fact}
      origin={originOf(one, props.fact)}
      value={seenValue(one, props.fact)}
      was={valueOf(one.picture.facts, props.fact)}
      onClose={props.onClose}
    />
  );
};

/** Mixed: each value with how many pictures have it, a click selecting those. */
const Mixed = (props: { readonly values: readonly [string, Picture[]][] }) => {
  const [, store] = useStore((s) => s.selected);
  return (
    <ul className="mixed" aria-label="Values">
      {props.values.map(([text, pictures]) => (
        <li key={text}>
          <button
            type="button"
            className="link"
            onClick={() => store.select(pictures.map((p) => p.id))}
          >
            {text || "Not set"}
          </button>{" "}
          <small>{pictures.length}</small>
        </li>
      ))}
    </ul>
  );
};

/**
 * Where many pictures differ, one line: how many values, and how many have none, with Show
 * values to list them.
 */
const MixedLine = (props: {
  readonly values: readonly [string, Picture[]][];
  /** The line, where it isn't how many values. */
  readonly words?: string;
}) => {
  const [open, setOpen] = useState(false);
  const set = props.values.filter(([t]) => t).length;
  const none = props.values.find(([t]) => !t)?.[1].length ?? 0;
  return (
    <div className="mixed-line">
      <p>
        <span className="truncate">
          {props.words ??
            `${set} ${set === 1 ? "value" : "values"}${none ? `, ${none} not set` : ""}`}
        </span>
        <button type="button" className="link" onClick={() => setOpen(!open)}>
          {open ? "Hide values" : "Show values"}
        </button>
      </p>
      {open && <Mixed values={props.values} />}
    </div>
  );
};

/**
 * The zone in use under the Time zone box: against UTC, named by the place where the pictures were
 * taken when that zone agrees, and the place's own beside it when not. Only for one zone.
 */
const ZoneLine = ({ seen }: { readonly seen: readonly Seen[] }) => {
  const zones = new Set(seen.map((s) => textOf(seenValue(s, "zone"))));
  const zone = zones.size === 1 ? ([...zones][0] as string) : "";
  const placed = seen.find(
    (s) => textOf(seenValue(s, "lat")) !== "" && textOf(seenValue(s, "lon")) !== "",
  );
  const lat = placed ? Number(textOf(seenValue(placed, "lat"))).toFixed(4) : "";
  const lon = placed ? Number(textOf(seenValue(placed, "lon"))).toFixed(4) : "";
  const near = useQuery({
    queryKey: ["places", "near", lat, lon],
    queryFn: () => answer(api.places.near.$get({ query: { lat, lon } })),
    enabled: zone !== "" && lat !== "",
    staleTime: Infinity,
  });
  if (!zone) return null;
  const taken = textOf(seenValue(placed ?? (seen[0] as Seen), "taken"));
  return (
    <p className="zone-line muted">
      {zoneInUse(zone, taken || undefined, near.data?.town?.timeZone)}
    </p>
  );
};

/** What a field needs: the pictures seen, and collecting a change. */
interface FieldProps {
  readonly seen: readonly Seen[];
  readonly fact: string;
  /** Its name, where it isn't the fact's own. */
  readonly name?: string;
  /** A long text, in a box of several lines. */
  readonly long?: boolean;
  /** Choices, in place of typing. */
  readonly choices?: readonly string[];
  /** Asks for the keys, each time it changes: a fix opening this box. */
  readonly focus?: number | undefined;
}

/**
 * One value: typed or chosen, set on every picture on Enter or on leaving the box. A box left
 * empty where the pictures differ changes nothing.
 */
const Field = (props: FieldProps) => {
  const collect = useCollect();
  const [changes] = useStore((s) => s.changes);
  const [open, setOpen] = useState(false);
  const values = valuesOf(props.seen, props.fact);
  const mixed = values.length > 1;
  const shown = mixed ? "" : (values[0]?.[0] ?? "");
  const [draft, setDraft] = useState(shown);
  const [was, setWas] = useState(shown);
  // A value changed elsewhere (another field, a write, the picks) shows here.
  if (was !== shown) {
    setWas(shown);
    setDraft(shown);
  }
  const name = props.name ?? factName(props.fact);
  const box = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  useEffect(() => {
    if (props.focus === undefined) return;
    box.current?.focus();
    box.current?.scrollIntoView?.({ block: "center" });
  }, [props.focus]);
  const commit = (text: string): void => {
    if (text === shown || (mixed && !text.trim())) return;
    collect(
      setChange(
        props.seen.map((s) => s.picture),
        props.fact,
        text.trim(),
        { changes },
      ),
    );
  };
  const keys = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (e.key === "Enter" && !(props.long && e.shiftKey)) {
      e.preventDefault();
      commit(draft);
    }
  };
  const input = props.choices ? (
    <select
      ref={box}
      aria-label={name}
      value={mixed ? "" : shown}
      onChange={(e) => commit(e.target.value)}
    >
      <option value="">{mixed ? "Mixed" : "none"}</option>
      {props.choices.map((c) => (
        <option key={c} value={c}>
          {label(c)}
        </option>
      ))}
    </select>
  ) : props.long ? (
    <textarea
      ref={box}
      aria-label={name}
      rows={2}
      value={draft}
      placeholder={mixed ? "Mixed" : ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={keys}
    />
  ) : (
    <input
      ref={box}
      aria-label={name}
      value={draft}
      placeholder={mixed ? "Mixed" : ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={keys}
    />
  );
  return (
    <div className="field">
      <span className="field-name">
        {name}
        <Mark seen={props.seen} fact={props.fact} onOpen={() => setOpen(!open)} />
      </span>
      {input}
      {mixed && <MixedLine values={values} />}
      {open && <Detail seen={props.seen} fact={props.fact} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** The words of each tag group. */
const GROUP_WORDS: Readonly<Record<TagFact, string>> = {
  who: "Who",
  what: "What",
  scene: "Scene",
  keywords: "Keywords",
};

/**
 * One tag group: none, one or many tags. Each tag says how many of the pictures have it, with a
 * button to take it off them all and, where only some have it, one to add it to the rest. Tags
 * typed in the box (several split by `;`) go on every picture.
 */
const TagGroup = (props: { readonly seen: readonly Seen[]; readonly group: TagFact }) => {
  const collect = useCollect();
  const [changes] = useStore((s) => s.changes);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const { group } = props;
  const pictures = props.seen.map((s) => s.picture);
  const counts = new Map<string, number>();
  for (const s of props.seen)
    for (const t of seenValue(s, group) as string[]) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tags = [...counts].toSorted(([a], [b]) => a.localeCompare(b));
  const name = GROUP_WORDS[group];
  const change = (tag: string, how: "add" | "remove"): void =>
    collect(tagChange(pictures, tagOf(group, tag), how, changes));
  const add = (): void => {
    for (const t of tagsIn(draft))
      change(t.startsWith(`${group}|`) ? t.slice(group.length + 1) : t, "add");
    setDraft("");
  };
  return (
    <div className="field tags">
      <span className="field-name">
        {name}
        <Mark seen={props.seen} fact={group} onOpen={() => setOpen(!open)} />
      </span>
      <ul className="chips" aria-label={name}>
        {tags.map(([tag, n]) => {
          const shown = tag.replaceAll("|", " › ");
          return (
            <li key={tag} data-partial={n < pictures.length || undefined}>
              <span>{shown}</span>
              {n < pictures.length && (
                <>
                  <small>
                    {n}/{pictures.length}
                  </small>
                  <button
                    type="button"
                    className="chip-add"
                    aria-label={`Add ${shown} to all`}
                    onClick={() => change(tag, "add")}
                  >
                    +
                  </button>
                </>
              )}
              <button
                type="button"
                className="chip-off"
                aria-label={`Take ${shown} off`}
                onClick={() => change(tag, "remove")}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      <input
        aria-label={`Add to ${name}`}
        value={draft}
        placeholder="Add tags, split by ;"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          add();
        }}
      />
      {open && <Detail seen={props.seen} fact={group} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** A tag group's mark in the tag box, and what it opens. */
const GroupMark = (props: { readonly seen: readonly Seen[]; readonly group: TagFact }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Mark seen={props.seen} fact={props.group} onOpen={() => setOpen(!open)} />
      {open && <Detail seen={props.seen} fact={props.group} onClose={() => setOpen(false)} />}
    </>
  );
};

/**
 * A photo's color and dynamic range as a line of its facts, and its print file's; then the notes on
 * its files: HDR not kept, too small to print, a print file to re-export, no profile, or a print
 * file alone. None holds a Sync back but the last, which Sync never sends.
 */
const FileLines = ({ picture }: { readonly picture: Picture }) => {
  const lines = colorLines(picture);
  const notes = notesOf(picture);
  if (!lines.length && !notes.length) return null;
  return (
    <>
      {lines.map((line) => (
        <p key={line} className="muted range-line">
          Color: {line}
        </p>
      ))}
      {notes.map((note) => (
        <p key={note} className="callout range-lost">
          {note}
        </p>
      ))}
    </>
  );
};

/** People Lightroom named in a picture's faces that its Who tags lack, to add as Who tags. */
const Faces = (props: { readonly seen: Seen; readonly faces: readonly string[] }) => {
  const collect = useCollect();
  const [changes] = useStore((s) => s.changes);
  const known = useQuery({ queryKey: ["tags"], queryFn: () => answer(api.tags.$get()) });
  // A name the library already tags under a longer path keeps that path.
  const pathOf = (face: string): string =>
    (known.data?.who ?? [])
      .map((t) => t.tag)
      .find((t) => (t.split("|").at(-1) as string).toLowerCase() === face.toLowerCase()) ?? face;
  return (
    <div className="callout faces">
      <span>Lightroom's faces name {props.faces.join(", ")}.</span>
      <button
        type="button"
        className="btn btn--sm"
        // Until the library's tags are in, a name's longer path isn't known.
        disabled={!known.data}
        onClick={() => {
          for (const f of props.faces)
            collect(tagChange([props.seen.picture], `who|${pathOf(f)}`, "add", changes));
        }}
      >
        Add as Who
      </button>
    </div>
  );
};

/** A day as a short date, such as "Jan 10". */
const shortDay = (day: string): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The days some pictures were taken: one day, or how many from the first to the last. */
export const daysText = (pictures: readonly Picture[]): string => {
  const days = [...new Set(pictures.flatMap((p) => (p.day ? [p.day] : [])))].toSorted();
  if (!days.length) return "";
  if (days.length === 1) return dayText(days[0] as string);
  return `${days.length} days, ${shortDay(days[0] as string)} to ${shortDay(days.at(-1) as string)}`;
};

/** A picture's place in words: town, state and country that are set. */
const placeText = (s: Seen): string =>
  ["town", "state", "country"]
    .map((f) => textOf(seenValue(s, f)))
    .filter(Boolean)
    .join(", ");

/** Many pictures' places, in one line: how many are on the map, their named places, and how many are not. */
const placeLine = (seen: readonly Seen[]): string => {
  const places = new Set(seen.map(placeText).filter(Boolean)).size;
  const missing = seen.filter(
    (s) => !textOf(seenValue(s, "lat")) || !textOf(seenValue(s, "lon")),
  ).length;
  const placed = seen.length - missing;
  return [
    placed ? `${placed} on the map` : "None on the map",
    ...(places ? [`${places} named ${places === 1 ? "place" : "places"}`] : []),
    ...(missing ? [`${missing} missing`] : []),
  ].join(", ");
};

/** Many pictures' times, in one line: their days, and how many have no zone. */
const timeLine = (seen: readonly Seen[]): string => {
  const days = daysText(seen.map((s) => s.picture)) || "No times";
  const zones = new Set(seen.map((s) => textOf(seenValue(s, "zone"))).filter(Boolean));
  const none = seen.filter((s) => !textOf(seenValue(s, "zone"))).length;
  return [
    days,
    ...(zones.size === 1 ? [zoneLabel([...zones][0] as string)] : []),
    ...(none ? [`${none} with no zone`] : []),
  ].join(" · ");
};

/** The picture at the top, or a few of many and how many, with its state or their days. */
const Head = ({ seen }: { readonly seen: readonly Seen[] }) => {
  const [album] = useStore((s) => s.album);
  // A preview that can't be drawn (a file with none) shows the plain square instead.
  const [broken, setBroken] = useState<string>();
  if (seen.length > 1)
    return (
      <div className="card">
        <span className="thumbs">
          {seen.slice(0, 3).map((s) => {
            const src = pictureThumb(s.picture);
            return src ? <img key={s.picture.id} src={src} alt="" /> : null;
          })}
        </span>
        <div>
          <p className="card-name">{seen.length} selected</p>
          <p className="muted">{daysText(seen.map((s) => s.picture)) || "No times"}</p>
        </div>
        <StateCounts pictures={seen.map((s) => s.picture)} album={album} />
      </div>
    );
  const p = (seen[0] as Seen).picture;
  const src = pictureThumb(p);
  return (
    <div className="card">
      {src && src !== broken ? (
        <img src={src} alt={p.facts.alt ?? ""} onError={() => setBroken(src)} />
      ) : (
        <span className="no-preview" aria-hidden="true" />
      )}
      <div>
        <p className="card-name">
          <Truncate text={leafOf(nameOf(p))} />
        </p>
        {folderOf(nameOf(p)) && (
          <p className="muted card-folder">
            <Truncate text={folderOf(nameOf(p))} />
          </p>
        )}
        <p className="muted">
          {[p.stack?.camera, p.day && `${dayText(p.day)}, ${p.facts.taken?.slice(11, 16) ?? ""}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <StateLine picture={p} album={album} />
    </div>
  );
};

/** One picture's status with each place it goes, and why one is held back. */
const Standings = ({ picture }: { readonly picture: Picture }) => (
  <ul className="standings">
    {(picture.stack?.standings ?? []).map((s) => (
      <li key={s.to}>
        <StatusMark status={s.status} why={s.why} />
        <span className="truncate" title={s.to}>
          {s.to}
          {s.why && <small>{s.why.join(", ")}</small>}
        </span>
      </li>
    ))}
  </ul>
);

/** The pictures selected, with their values as the unsaved edits leave them. */
const useSeen = (): Seen[] => {
  const picked = usePicked();
  const [changes] = useStore((s) => s.changes);
  const { kept } = useKept();
  return picked.map((picture) => {
    const { values, origins } = applied(picture, changes, kept);
    return { picture, values, origins };
  });
};

/** A fix asked for: which editor, and a count so the same one asked again opens again. */
interface Asked {
  readonly to: Fix;
  readonly n: number;
}

/**
 * The right column with pictures selected: what needs attention, with fixes; unsaved edits and
 * suggestions; then tags, place, time, alt text and the rest, each folding.
 */
export const SelectionPanel = (props: {
  readonly asked?: Asked | undefined;
  readonly onFix: OnFix;
}) => {
  const seen = useSeen();
  const pictures = useMemo(() => seen.map((s) => s.picture), [seen]);
  const [album] = useStore((s) => s.album);
  const [changes] = useStore((s) => s.changes);
  const [drawer, setDrawer] = useState<"place" | "time">();
  const [focus, setFocus] = useState<{ fact: string; n: number }>();
  const rows = useMemo(
    () => rowsOf(asEdited(pictures, changes), album),
    [pictures, changes, album],
  );
  const edits = useEditRows(pictures);
  // A fix asked for opens its drawer or puts the cursor in its box, once per ask.
  const [handled, setHandled] = useState(0);
  if (props.asked && props.asked.n !== handled) {
    const asked = props.asked;
    setHandled(asked.n);
    if (asked.to === "place" || asked.to === "time") setDrawer(asked.to);
    else setFocus({ fact: asked.to, n: asked.n });
  }
  if (!seen.length) return null;
  const many = seen.length > 1;
  const ready = edits.filter((r) => !r.waiting);
  const waiting = edits.filter((r) => r.waiting);
  const since = conflictsOf(changes, pictures).length;
  const inCloud = pictures.filter((p) => p.cloud?.ref.album === album);
  const one = many ? undefined : (seen[0] as Seen);
  const stack = one?.picture.stack;
  const focused = (fact: string): number | undefined =>
    focus?.fact === fact ? focus.n : undefined;
  return (
    <aside className="selection-panel" aria-label="Selected">
      <Head seen={seen} />
      {one && <FileLines picture={one.picture} />}
      {(rows.length > 0 || since > 0) && (
        <Section id="panel.needs" title="Needs attention" summary={rows.length + since}>
          <AttentionRows rows={rows} of={seen.length} onFix={props.onFix} />
          <ChangedSince pictures={pictures} />
        </Section>
      )}
      {ready.length > 0 && (
        <Section id="panel.edits" title="Unsaved edits" summary={ready.length}>
          <EditRows rows={ready} many={many} />
          <div className="row-actions">
            <SaveEdits pictures={pictures} />
            <DiscardEdits rows={ready} />
          </div>
        </Section>
      )}
      {waiting.length > 0 && (
        <Section id="panel.suggestions" title="Suggestions" summary={waiting.length}>
          <SuggestionRows rows={waiting} many={many} />
        </Section>
      )}
      <Section id="panel.tags" title="Tags">
        <TagBox pictures={pictures} renderMark={(g) => <GroupMark seen={seen} group={g} />} />
        <TagGroup seen={seen} group="keywords" />
        {one && stack?.faces && <Faces seen={one} faces={stack.faces} />}
        <QuickTags pictures={pictures} />
        <PaintTags />
      </Section>
      <Section
        id="panel.place"
        title="Place"
        actions={
          <IconButton
            label="Change place"
            className="btn btn--ghost btn--sm"
            onClick={() => setDrawer("place")}
          >
            Change…
          </IconButton>
        }
      >
        {many && <MixedLine values={valuesOf(seen, "town")} words={placeLine(seen)} />}
        <Field seen={seen} fact="town" />
        <Field seen={seen} fact="state" />
        <Field seen={seen} fact="country" />
      </Section>
      <Section
        id="panel.time"
        title="Time"
        actions={
          <IconButton
            label="Change time"
            className="btn btn--ghost btn--sm"
            onClick={() => setDrawer("time")}
          >
            Change…
          </IconButton>
        }
      >
        {many ? (
          <MixedLine values={valuesOf(seen, "taken")} words={timeLine(seen)} />
        ) : (
          <Field seen={seen} fact="taken" />
        )}
        <Field seen={seen} fact="zone" name="Time zone" />
        <ZoneLine seen={seen} />
      </Section>
      <Section id="panel.alt" title="Alt text">
        <Field seen={seen} fact="alt" long focus={focused("alt")} />
      </Section>
      <Section id="panel.words" title="Words">
        <Field seen={seen} fact="title" />
        <Field seen={seen} fact="headline" />
        <Field seen={seen} fact="caption" long />
        <Field seen={seen} fact="creator" />
        <Field seen={seen} fact="credit" />
        <Field seen={seen} fact="copyright" />
      </Section>
      <Section id="panel.rights" title="Rights and release">
        <Field seen={seen} fact="release" choices={RELEASES} focus={focused("release")} />
        <Field seen={seen} fact="rating" />
        <Field seen={seen} fact="label" />
      </Section>
      {one?.picture.stack?.standings.length ? (
        <Section id="panel.status" title="Sync">
          <Standings picture={one.picture} />
        </Section>
      ) : null}
      {inCloud.length > 0 && (
        <Section id="panel.cloud" title="On the site" summary={inCloud.length}>
          <PictureActions pictures={inCloud} />
        </Section>
      )}
      {stack && (
        <Section id="panel.camera" title="Camera">
          <p>{stack.camera ?? <span className="muted">No camera named.</span>}</p>
          {stack.gear && (
            <ul className="gear" aria-label="Gear">
              {stack.gear.map((g) => (
                <li key={g.kind}>
                  {g.href ? (
                    <a href={g.href} target="_blank" rel="noreferrer" title="On the site's Toolkit">
                      {g.name}
                    </a>
                  ) : (
                    <span title="Toolkit doesn't list it yet: a sync adds it">{g.name}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {stack && (
        <Section id="panel.files" title="Files" summary={stack.files.length}>
          <ul className="files">
            {stack.files.map((f, i) => (
              <li key={f.file}>
                <Truncate text={f.name} /> <small>{i ? stack.why[i - 1] : f.kind}</small>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {drawer === "place" && <PlaceDrawer onClose={() => setDrawer(undefined)} />}
      {drawer === "time" && <TimeDrawer onClose={() => setDrawer(undefined)} />}
    </aside>
  );
};

/**
 * The right column: the pictures selected, or the album overview with none. A fix from either
 * selects the pictures it is for and opens its editor here.
 */
export const RightColumn = () => {
  const [picked, store] = useStore((s) => s.selected.size > 0);
  const [asked, setAsked] = useState<Asked>();
  // An ask is for the selection it made: once that is cleared, a new selection opens nothing.
  if (!picked && asked) setAsked(undefined);
  const onFix: OnFix = (ids, to) => {
    store.select(ids);
    if (to === "alt") store.fold("panel.alt", true);
    if (to === "release") store.fold("panel.rights", true);
    setAsked((was) => ({ to, n: (was?.n ?? 0) + 1 }));
  };
  return picked ? <SelectionPanel asked={asked} onFix={onFix} /> : <AlbumOverview onFix={onFix} />;
};
