// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { answer, api, type Previewed, type Stack, thumbUrl } from "./api.ts";
import { filesOf, named } from "./edit.ts";
import { Editor, usePreviewing } from "./Editors.tsx";
import { dayText, groupOf, label } from "./model.ts";
import { Empty } from "./shared/Overlays.tsx";

/** The inspector's sections that a key opens. */
export type Section = "time" | "place" | "tags" | "words";

/** Each section's facts, in the order they show. */
const SECTIONS: readonly {
  readonly id: Section;
  readonly name: string;
  readonly facts: readonly string[];
}[] = [
  {
    id: "words",
    name: "Words",
    facts: ["title", "headline", "caption", "alt", "creator", "credit", "copyright"],
  },
  { id: "tags", name: "Tags", facts: ["who", "what", "scene", "keywords", "release"] },
  { id: "place", name: "Place", facts: ["town", "state", "country", "lat", "lon"] },
  { id: "time", name: "Time", facts: ["taken", "zone"] },
];

/** A fact's value as text. */
const shown = (value: unknown): string =>
  Array.isArray(value) ? value.join(", ") : value === undefined ? "" : String(value);

/** A section's heading, with the button that opens its editor or closes it. */
const Heading = (props: {
  readonly id: Section;
  readonly name: string;
  readonly section: Section | undefined;
  readonly onSection: (s: Section | undefined) => void;
}) => {
  const editing = props.section === props.id;
  return (
    <header>
      <h2>{props.name}</h2>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        aria-expanded={editing}
        aria-label={`${editing ? "Close" : "Edit"} ${props.name.toLowerCase()}`}
        onClick={() => props.onSection(editing ? undefined : props.id)}
      >
        {editing ? "Close" : "Edit"}
      </button>
    </header>
  );
};

/** The picture at the top: its thumbnail, name, camera and when. */
const Card = ({ stack }: { readonly stack: Stack }) => (
  <div className="card">
    <img src={thumbUrl(stack.id, "thumb")} alt={stack.facts.alt ?? ""} />
    <div>
      <p className="card-name" title={stack.id}>
        {stack.files[0]?.name}
      </p>
      <p className="muted">
        {[stack.camera, stack.day && `${dayText(stack.day)}, ${stack.facts.taken?.slice(11, 16)}`]
          .filter(Boolean)
          .join(" · ")}
      </p>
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
    </div>
  </div>
);

/** People Lightroom named in a picture's faces that its Who tags lack, to add as Who tags. */
const Faces = (props: {
  readonly stack: Stack;
  readonly faces: readonly string[];
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const run = usePreviewing(props.onPreview);
  const known = useQuery({ queryKey: ["tags"], queryFn: () => answer(api.tags.$get()) });
  // A name the library already tags under a longer path keeps that path.
  const pathsOf = (face: string): string[] => {
    const paths = (known.data?.who ?? [])
      .map((t) => t.tag)
      .filter((t) => (t.split("|").at(-1) as string).toLowerCase() === face.toLowerCase());
    return paths.length ? paths : [face];
  };
  const add = (paths: readonly string[]): void =>
    run.edit(`Who for ${named([props.stack])}`, [
      { files: filesOf(props.stack), add: paths.map((p) => `who|${p}`) },
    ]);
  const choices = props.faces.map((f) => [f, pathsOf(f)] as const);
  const plain = choices.every(([, paths]) => paths.length === 1);
  return (
    <div className="callout faces">
      <span>Lightroom's faces name {props.faces.join(", ")}.</span>
      {plain ? (
        <button
          type="button"
          className="btn btn--sm"
          disabled={run.pending}
          onClick={() => add(choices.map(([, paths]) => paths[0] as string))}
        >
          Add as Who
        </button>
      ) : (
        choices.flatMap(([, paths]) =>
          paths.map((p) => (
            <button
              key={p}
              type="button"
              className="btn btn--sm"
              disabled={run.pending}
              onClick={() => add([p])}
            >
              Add as {p.replaceAll("|", " › ")}
            </button>
          )),
        )
      )}
      {run.error && <p className="problem">{run.error.message}</p>}
    </div>
  );
};

/** Several pictures at the top: a few thumbnails, and how many. */
const Many = ({ stacks }: { readonly stacks: readonly Stack[] }) => (
  <div className="card">
    <span className="thumbs">
      {stacks.slice(0, 3).map((s) => (
        <img key={s.id} src={thumbUrl(s.id, "thumb")} alt="" />
      ))}
    </span>
    <div>
      <p className="card-name">{stacks.length} selected</p>
      <p className="muted">An edit here changes them all.</p>
    </div>
  </div>
);

export const Inspector = (props: {
  readonly stack: Stack | undefined;
  readonly section: Section | undefined;
  readonly onSection: (s: Section | undefined) => void;
  /** The pictures picked, which the editors change together. */
  readonly picked: readonly Stack[];
  /** Every picture in the folder. */
  readonly all: readonly Stack[];
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const open = useRef<HTMLElement>(null);
  useEffect(() => {
    open.current?.scrollIntoView({ block: "nearest" });
  }, [props.section]);
  const { stack } = props;
  const editing = props.picked.length ? props.picked : stack ? [stack] : [];
  const editor = (id: Section) =>
    props.section === id && (
      <Editor
        section={id}
        stacks={editing}
        all={props.all}
        onPreview={props.onPreview}
        onCancel={() => props.onSection(undefined)}
      />
    );
  if (!stack && props.picked.length < 2)
    return (
      <aside className="inspector">
        <Empty title="Nothing picked">
          Pick a picture to see its facts and edit them. Shift or ⌘ picks more.
        </Empty>
      </aside>
    );
  if (props.picked.length > 1)
    return (
      <aside className="inspector">
        <Many stacks={props.picked} />
        {SECTIONS.map((sec) => (
          <section
            key={sec.id}
            className="panel"
            ref={props.section === sec.id ? open : undefined}
            data-open={props.section === sec.id || undefined}
          >
            <Heading {...sec} section={props.section} onSection={props.onSection} />
            {editor(sec.id)}
          </section>
        ))}
      </aside>
    );
  const one = stack as Stack;
  const facts = one.facts as unknown as Readonly<Record<string, unknown>>;
  const sources = one.sources as Readonly<Record<string, string>>;
  return (
    <aside className="inspector">
      <Card stack={one} />
      {one.alone && <p className="callout warn">{label(one.alone)}</p>}
      <section className="panel">
        <header>
          <h2>Where it goes</h2>
        </header>
        {one.standings.length ? (
          <ul className="standings">
            {one.standings.map((s) => (
              <li key={s.to}>
                <span className={`badge ${groupOf(s.status)}`}>{label(s.status)}</span>
                <span>
                  {s.to}
                  {s.why && <small>{s.why.join(", ")}</small>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No item or gallery takes it.</p>
        )}
      </section>
      {SECTIONS.map((sec) => {
        const off = sec.facts.filter((f) => one.disagree?.includes(f as never));
        return (
          <section
            key={sec.id}
            className="panel"
            ref={props.section === sec.id ? open : undefined}
            data-open={props.section === sec.id || undefined}
          >
            <Heading {...sec} section={props.section} onSection={props.onSection} />
            {off.length > 0 && (
              <p className="callout warn">
                The RAW's Lightroom sidecar says otherwise about {off.join(", ")}.
              </p>
            )}
            {sec.id === "tags" && one.faces && (
              <Faces stack={one} faces={one.faces} onPreview={props.onPreview} />
            )}
            {editor(sec.id) || (
              <dl>
                {sec.facts.map((f) => (
                  <div key={f}>
                    <dt>{label(f)}</dt>
                    <dd>
                      {shown(facts[f]) || <span className="muted">none</span>}
                      {sources[f] && <small title="Where it came from">{sources[f]}</small>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        );
      })}
      <section className="panel">
        <header>
          <h2>Files</h2>
        </header>
        <ul className="files">
          {one.files.map((f, i) => (
            <li key={f.file} title={f.file}>
              {f.name} <small>{i ? one.why[i - 1] : f.kind}</small>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
};
