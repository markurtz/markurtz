// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useEffect, useRef } from "react";
import type { Stack } from "./api.ts";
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

export const Inspector = (props: {
  readonly stack: Stack | undefined;
  readonly section: Section | undefined;
  readonly selected: number;
}) => {
  const open = useRef<HTMLElement>(null);
  useEffect(() => open.current?.scrollIntoView({ block: "nearest" }), [props.section]);
  const { stack } = props;
  if (!stack)
    return (
      <aside className="inspector">
        <p className="empty">
          {props.selected > 1 ? `${props.selected} selected` : "Pick a picture to see its facts."}
        </p>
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
          <h2>{sec.name}</h2>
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
