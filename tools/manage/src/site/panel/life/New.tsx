// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * + New: a new entry of one kind, made as a draft from its title and the facts its kind can't be
 * made without. Its slug comes from the title unless one is typed. Once made, the site goes to its
 * page (or its list, for an entry shown as a card) and the panel follows. Nothing is written until
 * every fact passes the site's rules; each problem shows at its field.
 *
 * @module
 */

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { ToolProps } from "../registry.ts";
import { type Choices, makeEntry, type NewForm, readNewForm } from "./api.ts";
import { NEW_TITLE_KEY, openMade } from "./parts.tsx";
import { keyWords, LIFE } from "./words.ts";

/** A field's problem, tied to it for screen readers. */
const Problem = ({ id, text }: { readonly id: string; readonly text: string | undefined }) =>
  text ? (
    <p className="life-problem" id={id}>
      {text}
    </p>
  ) : null;

/** One asked fact: a menu or boxes for a label, a whole number, or words. */
const Fact = ({
  name,
  choices,
  number,
  value,
  problem,
  onValue,
}: {
  readonly name: string;
  readonly choices: Choices | undefined;
  readonly number: boolean;
  readonly value: unknown;
  readonly problem: string | undefined;
  readonly onValue: (value: unknown) => void;
}) => {
  const id = useId();
  const described = problem ? { "aria-describedby": `${id}-problem`, "aria-invalid": true } : {};
  if (choices?.many) {
    const picked = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset className="field life-choices" {...described}>
        <legend>{keyWords(name)}</legend>
        {choices.values.map((c) => (
          <label key={c.value} className="life-choice">
            <input
              type="checkbox"
              checked={picked.includes(c.value)}
              onChange={(e) =>
                onValue(
                  e.target.checked ? [...picked, c.value] : picked.filter((v) => v !== c.value),
                )
              }
            />
            {c.words}
          </label>
        ))}
        <Problem id={`${id}-problem`} text={problem} />
      </fieldset>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{keyWords(name)}</label>
      {choices ? (
        <select
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onValue(e.target.value || undefined)}
          {...described}
        >
          <option value="">{LIFE.choose}</option>
          {choices.values.map((c) => (
            <option key={c.value} value={c.value}>
              {c.words}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type="text"
          {...(number && { inputMode: "numeric" as const })}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onValue(e.target.value || undefined)}
          {...described}
        />
      )}
      <Problem id={`${id}-problem`} text={problem} />
    </div>
  );
};

/** The form for one kind, once its form is read. */
const NewEntry = ({ form }: { readonly form: NewForm }) => {
  const titleId = useId();
  const slugId = useId();
  const [title, setTitle] = useState(() => sessionStorage.getItem(NEW_TITLE_KEY) ?? "");
  const [slug, setSlug] = useState("");
  // What most entries of the kind share starts filled in: every album's camera.
  const [facts, setFacts] = useState<Record<string, unknown>>(() => ({ ...form.suggests }));
  const [problems, setProblems] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const formBox = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);
  // A refused draft puts the focus on its first problem: the field it is at, or the words below.
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (!refusals) return;
    formBox.current?.querySelector<HTMLElement>("[aria-invalid=true], [role=alert]")?.focus();
  }, [refusals]);
  const refuse = (found: Readonly<Record<string, string>>): void => {
    setProblems(found);
    setRefusals((n) => n + 1);
  };
  const lists = new Set(form.lists);
  const numbers = new Set(form.numbers);
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    // A key that takes a list of words gets the one typed.
    const sent = Object.fromEntries(
      Object.entries(facts).map(([k, v]) => [
        k,
        lists.has(k) && typeof v === "string"
          ? [v]
          : numbers.has(k) && typeof v === "string"
            ? Number(v)
            : v,
      ]),
    );
    const got = await makeEntry({
      kind: form.kind,
      title,
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      facts: sent,
    });
    setBusy(false);
    if (!got.ok) return refuse({ "": `${LIFE.failed}: ${got.message}` });
    if (!got.value.ok) return refuse(got.value.problems);
    sessionStorage.removeItem(NEW_TITLE_KEY);
    openMade(got.value);
    return undefined;
  };
  // A problem with a key the form doesn't ask, or with the page as a whole, shows at its foot.
  const shown = new Set(["title", "slug", ...form.asks]);
  const rest = Object.entries(problems).filter(([k]) => !shown.has(k));
  return (
    <form className="life-form" ref={formBox} onSubmit={(e) => void submit(e)} noValidate>
      <p className="field-help">{LIFE.newHelp}</p>
      <div className="field">
        <label htmlFor={titleId}>{LIFE.newTitle}</label>
        <input
          id={titleId}
          ref={box}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          {...(problems["title"]
            ? { "aria-describedby": `${titleId}-problem`, "aria-invalid": true }
            : {})}
        />
        <Problem id={`${titleId}-problem`} text={problems["title"]} />
      </div>
      {form.asks.map((key) => (
        <Fact
          key={key}
          name={key}
          choices={form.choices[key]}
          number={numbers.has(key)}
          value={facts[key]}
          problem={problems[key]}
          onValue={(value) => setFacts((was) => ({ ...was, [key]: value }))}
        />
      ))}
      <div className="field">
        <label htmlFor={slugId}>{LIFE.newSlug}</label>
        <input
          id={slugId}
          type="text"
          spellCheck={false}
          autoCapitalize="none"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          aria-describedby={`${slugId}-help${problems["slug"] ? ` ${slugId}-problem` : ""}`}
          {...(problems["slug"] ? { "aria-invalid": true } : {})}
        />
        <p className="field-help" id={`${slugId}-help`}>
          {LIFE.newSlugHelp}
        </p>
        <Problem id={`${slugId}-problem`} text={problems["slug"]} />
      </div>
      {rest.length > 0 ? (
        <p className="life-problem" role="alert" tabIndex={-1}>
          {rest.map(([k, v]) => (k ? `${keyWords(k)}: ${v}` : v)).join(" · ")}
        </p>
      ) : null}
      <button type="submit" className="life-go" disabled={busy}>
        {busy ? LIFE.working : LIFE.newGo}
      </button>
    </form>
  );
};

/** + New's screen for a kind. */
export const newScreenFor = (kind: string) => {
  const Screen = (_props: ToolProps) => {
    const [form, setForm] = useState<NewForm>();
    const [problem, setProblem] = useState<string>();
    useEffect(() => {
      let live = true;
      const load = async (): Promise<void> => {
        const got = await readNewForm(kind);
        if (!live) return;
        if (got.ok) setForm(got.value);
        else setProblem(`${LIFE.failed}: ${got.message}`);
      };
      void load();
      return () => {
        live = false;
      };
    }, []);
    if (problem) return <p className="life-problem">{problem}</p>;
    return form ? <NewEntry form={form} /> : <p className="quiet">{LIFE.working}</p>;
  };
  Screen.displayName = `New${kind}`;
  return Screen;
};
