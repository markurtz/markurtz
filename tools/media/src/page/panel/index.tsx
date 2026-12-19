// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The right column with pictures picked: their values, section by section, each with where it
 * came from. One picture shows its own; many show a value they share as it is, and a value that
 * differs as Mixed, with how many have each. Editing a value sets it on every picture picked and
 * collects the change for the one review; nothing is written from here.
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useState } from "react";
import { RELEASES } from "@markurtz/media-contract/tags";
import { answer, api, type FactValue, type Picture } from "../api.ts";
import { MarkDetail, useCollect, useKept } from "../changes/index.tsx";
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
import { SourceMark, StatusMark, SyncMark, WHERE_WORDS, WhereMark } from "../shared/marks.tsx";
import { Section } from "../shared/Section.tsx";
import { pictureThumb } from "../shared/Tile.tsx";
import { PlaceDrawer } from "../places/index.tsx";
import { TimeDrawer } from "../time/index.tsx";
import { TagBox } from "../tags/TagBox.tsx";
import { PictureActions } from "../tools/PictureActions.tsx";
import { STATE_WORDS, stateOf } from "../filters/states.ts";
import { nameOf, statusOf, usePicked } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import "./panel.css";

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

/** Mixed: each value with how many pictures have it, a click picking those. */
const Mixed = (props: { readonly values: readonly [string, Picture[]][] }) => {
  const [, store] = useStore((s) => s.selected);
  return (
    <ul className="mixed" aria-label="Mixed">
      {props.values.map(([text, pictures]) => (
        <li key={text}>
          <button
            type="button"
            className="link"
            onClick={() => store.select(pictures.map((p) => p.id))}
          >
            {text || "none"}
          </button>{" "}
          <small>{pictures.length}</small>
        </li>
      ))}
    </ul>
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
    <select aria-label={name} value={mixed ? "" : shown} onChange={(e) => commit(e.target.value)}>
      <option value="">{mixed ? "Mixed" : "none"}</option>
      {props.choices.map((c) => (
        <option key={c} value={c}>
          {label(c)}
        </option>
      ))}
    </select>
  ) : props.long ? (
    <textarea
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
      {mixed && <Mixed values={values} />}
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

/** The picture at the top, or a few of many and how many. */
const Head = ({ seen }: { readonly seen: readonly Seen[] }) => {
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
          <p className="muted">A value set here is set on them all.</p>
        </div>
      </div>
    );
  const p = (seen[0] as Seen).picture;
  const src = pictureThumb(p);
  return (
    <div className="card">
      {src && <img src={src} alt={p.facts.alt ?? ""} />}
      <div>
        <p className="card-name" title={p.id}>
          {nameOf(p)}
        </p>
        <p className="muted">
          {[p.stack?.camera, p.day && `${dayText(p.day)}, ${p.facts.taken?.slice(11, 16) ?? ""}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
    </div>
  );
};

/** Where the pictures are, how the next Sync changes them, and their status with each place. */
const Status = ({ seen }: { readonly seen: readonly Seen[] }) => {
  const [album] = useStore((s) => s.album);
  if (seen.length > 1) {
    const by = new Map<string, number>();
    for (const s of seen) {
      const key = `${WHERE_WORDS[s.picture.where]}, ${STATE_WORDS[stateOf(s.picture, album)].name}`;
      by.set(key, (by.get(key) ?? 0) + 1);
    }
    return (
      <ul className="standings">
        {[...by].map(([k, n]) => (
          <li key={k}>
            {k} <small>{n}</small>
          </li>
        ))}
      </ul>
    );
  }
  const p = (seen[0] as Seen).picture;
  const status = statusOf(p, album);
  const standings = p.stack?.standings ?? [];
  return (
    <>
      <p className="where-line">
        <WhereMark where={p.where} /> {WHERE_WORDS[p.where]}
        {p.mark && <SyncMark mark={p.mark} />}
      </p>
      {standings.length ? (
        <ul className="standings">
          {standings.map((s) => (
            <li key={s.to}>
              <StatusMark status={s.status} why={s.why} />
              <span>
                {s.to}
                {s.why && <small>{s.why.join(", ")}</small>}
              </span>
            </li>
          ))}
        </ul>
      ) : status ? (
        <p>
          <StatusMark status={status} />
        </p>
      ) : (
        <p className="muted">No item or gallery takes it.</p>
      )}
    </>
  );
};

/** What needs a look: a picture alone, files that disagree, values changed since a change. */
const useWarnings = (seen: readonly Seen[]): string[] => {
  const [changes] = useStore((s) => s.changes);
  const pictures = seen.map((s) => s.picture);
  const many = seen.length > 1;
  return [
    ...pictures.flatMap((p) =>
      p.stack?.alone ? [`${many ? `${nameOf(p)}: ` : ""}${label(p.stack.alone)}`] : [],
    ),
    ...pictures.flatMap((p) =>
      p.stack?.disagree?.length
        ? [
            `${many ? `${nameOf(p)}: ` : ""}The RAW's Lightroom sidecar says otherwise about ${p.stack.disagree.join(", ")}.`,
          ]
        : [],
    ),
    ...conflictsOf(changes, pictures).map(
      (c) =>
        `${nameOf(c.picture)}: ${factName(c.fact)} changed since it was edited, from ${textOf(c.was) || "none"} to ${textOf(c.now) || "none"}.`,
    ),
  ];
};

/** The pictures picked, with their values as the changes collected leave them. */
const useSeen = (): Seen[] => {
  const picked = usePicked();
  const [changes] = useStore((s) => s.changes);
  const { kept } = useKept();
  return picked.map((picture) => {
    const { values, origins } = applied(picture, changes, kept);
    return { picture, values, origins };
  });
};

export const SelectionPanel = () => {
  const seen = useSeen();
  const warnings = useWarnings(seen);
  const [drawer, setDrawer] = useState<"place" | "time">();
  const [album] = useStore((s) => s.album);
  if (!seen.length) return null;
  const inCloud = seen.map((s) => s.picture).filter((p) => p.cloud?.ref.album === album);
  const one = seen.length === 1 ? (seen[0] as Seen) : undefined;
  const stack = one?.picture.stack;
  const facts = (list: readonly string[]) =>
    list.map((f) => <Field key={f} seen={seen} fact={f} />);
  return (
    <aside className="selection-panel" aria-label="Picked">
      <Head seen={seen} />
      <Section id="panel.status" title="Status and where it goes">
        <Status seen={seen} />
      </Section>
      <Section id="panel.tags" title="Tags">
        <TagBox
          pictures={seen.map((x) => x.picture)}
          renderMark={(g) => <GroupMark seen={seen} group={g} />}
        />
        <TagGroup seen={seen} group="keywords" />
        {one && stack?.faces && <Faces seen={one} faces={stack.faces} />}
      </Section>
      <Section id="panel.place" title="Place">
        {facts(["town", "state", "country", "lat", "lon"])}
        <button
          type="button"
          className="btn btn--sm"
          title="Find a town or a point, copy and paste a place, or fill places"
          onClick={() => setDrawer("place")}
        >
          Place…
        </button>
      </Section>
      <Section id="panel.time" title="Time">
        {facts(["taken", "zone"])}
        <button
          type="button"
          className="btn btn--sm"
          title="Shift times, set a zone, take the zone from the place, or line up cameras"
          onClick={() => setDrawer("time")}
        >
          Time…
        </button>
      </Section>
      <Section id="panel.words" title="Words">
        <Field seen={seen} fact="title" />
        <Field seen={seen} fact="headline" />
        <Field seen={seen} fact="caption" long />
        <Field seen={seen} fact="alt" long />
        {facts(["creator", "credit", "copyright"])}
      </Section>
      <Section id="panel.rights" title="Rights and release">
        <Field seen={seen} fact="release" choices={RELEASES} />
        {facts(["rating", "label"])}
      </Section>
      {inCloud.length > 0 && (
        <Section id="panel.cloud" title="Cloud" summary={inCloud.length}>
          <PictureActions pictures={inCloud} />
        </Section>
      )}
      {stack && (
        <Section id="panel.camera" title="Camera and gear">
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
              <li key={f.file} title={f.file}>
                {f.name} <small>{i ? stack.why[i - 1] : f.kind}</small>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {warnings.length > 0 && (
        <Section id="panel.warnings" title="Warnings" summary={warnings.length}>
          <ul className="problems">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Section>
      )}
      {drawer === "place" && <PlaceDrawer onClose={() => setDrawer(undefined)} />}
      {drawer === "time" && <TimeDrawer onClose={() => setDrawer(undefined)} />}
    </aside>
  );
};
