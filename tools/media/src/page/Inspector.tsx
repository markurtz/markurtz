// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useEffect, useRef } from "react";
import type { Previewed, Stack } from "./api.ts";
import { Editor } from "./Editors.tsx";
import { groupOf, label } from "./model.ts";

/** The inspector's sections that a key opens. */
export type Section = "time" | "place" | "tags" | "words";

/** Each section's facts, in the order they show. */
const SECTIONS: readonly {
  readonly id: Section;
  readonly name: string;
  readonly facts: readonly string[];
}[] = [
  { id: "time", name: "Time", facts: ["taken", "zone"] },
  { id: "place", name: "Place", facts: ["town", "state", "country", "lat", "lon"] },
  { id: "tags", name: "Tags", facts: ["who", "what", "scene", "keywords", "release"] },
  {
    id: "words",
    name: "Words",
    facts: ["title", "headline", "caption", "alt", "creator", "credit", "copyright"],
  },
];

/** A fact's value as text. */
const shown = (value: unknown): string =>
  Array.isArray(value) ? value.join(", ") : value === undefined ? "" : String(value);

/** A section's heading: a button that opens its editor, or closes it. */
const Heading = (props: {
  readonly id: Section;
  readonly name: string;
  readonly section: Section | undefined;
  readonly onSection: (s: Section | undefined) => void;
}) => (
  <h2>
    <button
      type="button"
      aria-expanded={props.section === props.id}
      onClick={() => props.onSection(props.section === props.id ? undefined : props.id)}
    >
      {props.name}
    </button>
  </h2>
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
    props.section === id &&
    editing.length > 0 && (
      <Editor section={id} stacks={editing} all={props.all} onPreview={props.onPreview} />
    );
  if (!stack || props.picked.length > 1)
    return (
      <aside className="inspector">
        <p className="empty">
          {props.picked.length > 1
            ? `${props.picked.length} selected`
            : "Pick a picture to see its facts."}
        </p>
        {props.picked.length > 1 &&
          SECTIONS.map((sec) => (
            <section key={sec.id} data-open={props.section === sec.id || undefined}>
              <Heading {...sec} section={props.section} onSection={props.onSection} />
              {editor(sec.id)}
            </section>
          ))}
      </aside>
    );
  const facts = stack.facts as unknown as Readonly<Record<string, unknown>>;
  const sources = stack.sources as Readonly<Record<string, string>>;
  return (
    <aside className="inspector">
      <section>
        <h2>Where it goes</h2>
        {stack.alone && <p className="problem">{label(stack.alone)}</p>}
        {stack.standings.length ? (
          <ul className="standings">
            {stack.standings.map((s) => (
              <li key={s.to}>
                <span className={`badge ${groupOf(s.status)}`}>{label(s.status)}</span> {s.to}
                {s.why && <small>{s.why.join(", ")}</small>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No item or gallery takes it.</p>
        )}
      </section>
      {SECTIONS.map((sec) => (
        <section
          key={sec.id}
          ref={props.section === sec.id ? open : undefined}
          data-open={props.section === sec.id || undefined}
        >
          <Heading {...sec} section={props.section} onSection={props.onSection} />
          {stack.disagree && sec.facts.some((f) => stack.disagree?.includes(f as never)) && (
            <p className="problem">
              The RAW's Lightroom sidecar says otherwise about{" "}
              {sec.facts.filter((f) => stack.disagree?.includes(f as never)).join(", ")}.
            </p>
          )}
          {editor(sec.id)}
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
        </section>
      ))}
      <section>
        <h2>Files</h2>
        {stack.camera && <p className="muted">{stack.camera}</p>}
        <ul className="files">
          {stack.files.map((f, i) => (
            <li key={f.file} title={f.file}>
              {f.name} <small>{i ? stack.why[i - 1] : f.kind}</small>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
};
