// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * + New: a new entry of one kind, made as a draft from its title and date (and the few facts its
 * kind has no way to hold for later, such as a link's address). Every other fact is written held,
 * to fill in on the draft's own screen. An album starts from the folder its pictures are in: what
 * the files say (dates, cameras, place) goes in, and the folder is added to the album with nothing
 * ticked to go up. Its slug comes from the title unless one is typed. Once made, the site goes to
 * it and the panel opens its screen: a page's Details (an album's Pictures, to choose from), or a
 * card's own facts on its list.
 *
 * @module
 */

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { localDay } from "../../../shared/words.ts";
import { LONG_TITLE, LongTitle } from "../Details.tsx";
import { typedNumber } from "../fields/Field.tsx";
import { albumOf, changeLocal, media } from "../pictures/model.ts";
import type { ToolProps } from "../registry.ts";
import {
  type Choices,
  type FromFolder,
  makeEntry,
  type NewForm,
  readFromFolder,
  readNewForm,
} from "./api.ts";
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

/** The date New starts with: the kind's own for today, or today's day for a kind that takes any. */
const dateStart = (form: NewForm): string => {
  const start = form.starts["date"];
  return typeof start === "string" ? start : localDay();
};

/** Adds a folder to an album's pictures, as its Pictures' Add folder does. */
const attach = (album: string, path: string): Promise<void> =>
  changeLocal((local) => ({
    ...local,
    albums: {
      ...local.albums,
      [album]: (local.albums[album] ?? []).some((f) => f.path === path)
        ? (local.albums[album] ?? [])
        : [...(local.albums[album] ?? []), { path, skip: [] }],
    },
  }));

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
  const [date, setDate] = useState(() => dateStart(form));
  const [found, setFound] = useState<{ path: string; from: FromFolder }>();
  const [reading, setReading] = useState<string>();
  const dateId = useId();
  const box = useRef<HTMLInputElement>(null);
  const formBox = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);
  // A refused draft puts the focus on its first problem: the field it is at, or the words below.
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (!refusals) return;
    const first = formBox.current?.querySelector<HTMLElement>(
      "[aria-invalid=true], [data-problem], [role=alert]",
    );
    // A group of choices can't take the focus itself: its first choice does.
    (first?.matches("fieldset") ? first.querySelector<HTMLElement>("input") : first)?.focus();
  }, [refusals]);
  const refuse = (said: Readonly<Record<string, string>>): void => {
    setProblems(said);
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
            ? typedNumber(v)
            : v,
      ]),
    );
    const got = await makeEntry({
      kind: form.kind,
      title,
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      facts: { ...found?.from.facts, ...sent, ...(form.date && date ? { date } : {}) },
    });
    setBusy(false);
    if (!got.ok) return refuse({ "": `${LIFE.failed}: ${got.message}` });
    if (!got.value.ok) return refuse(got.value.problems);
    sessionStorage.removeItem(NEW_TITLE_KEY);
    // The album's folder is added once it is made; failing that, it is added from its Pictures.
    if (found) await attach(albumOf(got.value.folder), found.path).catch(() => undefined);
    // Its own screen opens: an album made from a folder on its Pictures, to choose what goes up.
    openMade(got.value, found ? "pictures" : "details");
    return undefined;
  };
  const pick = async (): Promise<void> => {
    setProblems({});
    const { paths } = await media<{ paths: string[] }>("/pick-folders", {}).catch(() => ({
      paths: [] as string[],
    }));
    const [path] = paths;
    if (!path) return;
    setReading(path);
    const got = await readFromFolder(path);
    setReading(undefined);
    if (!got.ok) return setProblems({ folder: got.message });
    setFound({ path, from: got.value });
    setTitle((was) => was || got.value.title);
    const day = got.value.facts["date"];
    if (typeof day === "string") setDate(day);
    return undefined;
  };
  // A problem with a key the form doesn't ask, or with the page as a whole, shows at its foot.
  const shown = new Set(["title", "slug", "date", "folder", ...form.asks]);
  const rest = Object.entries(problems).filter(([k]) => !shown.has(k));
  return (
    <form className="life-form" ref={formBox} onSubmit={(e) => void submit(e)} noValidate>
      <p className="field-help">{LIFE.newHelp}</p>
      {form.folder ? (
        <div className="field life-folder">
          <button
            type="button"
            className="life-pick"
            disabled={busy || reading !== undefined}
            {...(problems["folder"]
              ? { "aria-describedby": `${dateId}-folder`, "data-problem": true }
              : {})}
            onClick={() => void pick()}
          >
            {found ? LIFE.pickAgain : LIFE.pickFolder}
          </button>
          <p className="field-help" aria-live="polite">
            {reading ? LIFE.readingFolder : found ? LIFE.foundIn(found.from.found) : null}
          </p>
          <Problem id={`${dateId}-folder`} text={problems["folder"]} />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={titleId}>{LIFE.newTitle}</label>
        <input
          id={titleId}
          ref={box}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          {...describedBy([
            title.trim().length > LONG_TITLE && `${titleId}-long`,
            problems["title"] && `${titleId}-problem`,
          ])}
          {...(problems["title"] ? { "aria-invalid": true } : {})}
        />
        <LongTitle id={`${titleId}-long`} title={title} />
        <Problem id={`${titleId}-problem`} text={problems["title"]} />
      </div>
      {form.date ? (
        <div className="field">
          <label htmlFor={dateId}>{LIFE.newDate}</label>
          <input
            id={dateId}
            type={form.date === "year" ? "text" : form.date === "month" ? "month" : "date"}
            {...(form.date === "year" && { inputMode: "numeric" as const })}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            {...(problems["date"]
              ? { "aria-describedby": `${dateId}-problem`, "aria-invalid": true }
              : {})}
          />
          <Problem id={`${dateId}-problem`} text={problems["date"]} />
        </div>
      ) : null}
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

/** The ids a field is described by, the ones that show; none when none do. */
const describedBy = (ids: readonly (string | false | undefined)[]) => {
  const shown = ids.filter(Boolean).join(" ");
  return shown ? { "aria-describedby": shown } : {};
};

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
