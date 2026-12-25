// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Facts row: the page's dates, tags and its kind's own keys, as one form made from the kind's
 * rules. Each change is checked as the site's build checks it: a value the site would refuse stays
 * in its field with the site's reason and isn't written, so the dev site never breaks on a half-typed
 * date; one it takes is written at once and the site redraws.
 *
 * @module
 */

import { Fragment, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { kindNamed } from "@markurtz/content/kinds";
import type { Site } from "@markurtz/content/site";
import { siteWithOrgs } from "./orgs.ts";
import {
  type PageLink,
  readAlbumGear,
  readNames,
  readPages,
  readSettings,
  stagePicture,
  type ToFill,
} from "../api.ts";
import { Fill, Group } from "../kit/parts.tsx";
import { albumOf } from "../pictures/model.ts";
import type { EditorProps } from "../registry.ts";
import { Field, NamesContext, PagesContext, StageContext } from "./Field.tsx";
import { checkFacts, type FieldSpec, type Short, specsOf, valueAt, withValue } from "./spec.ts";
import { fillAt, FillLine, FillMark, shownValue } from "./tofill.tsx";
import { TypingContext } from "./typed.tsx";
import { useUnsaved } from "../unsaved.ts";
import { FIELD_WORDS, neededWords, noFileWords, noPictureWords, plainly } from "./words.ts";

/** What a form reads once: the settings, every page, and the names other pages keep. */
interface FormData {
  readonly site?: Site;
  readonly pages?: readonly PageLink[];
  readonly names?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly error?: string;
}

/** The settings, every page and the names other pages keep, read once for the form. */
const useFormData = (): FormData => {
  const [data, setData] = useState<FormData>({});
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [file, pages, names] = await Promise.all([readSettings(), readPages(), readNames()]);
        const site = await siteWithOrgs(file.raw);
        if (live) setData({ site, pages, names });
      } catch (e) {
        if (live) setData({ error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return data;
};

/**
 * An album's camera and lenses as its pictures on the site say them, by field id, read again as
 * the page changes; none for another page, or when they can't be read.
 */
const useAlbumGear = (
  album: string | undefined,
  doc: unknown,
): Readonly<Record<string, string>> | undefined => {
  const [gear, setGear] = useState<Readonly<Record<string, string>>>();
  useEffect(() => {
    if (album === undefined) return;
    let live = true;
    readAlbumGear(album).then(
      (got) =>
        live && setGear(Object.fromEntries(Object.entries(got).map(([k, v]) => [`facts.${k}`, v]))),
      // The facts stay as typed with no guess beside them.
      () => live && setGear(undefined),
    );
    return () => {
      live = false;
    };
    // Read again as the page changes, such as after Accept.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as above
  }, [album, doc]);
  return album === undefined ? undefined : gear;
};

/** Whether a value is empty: no words, no list. */
const isEmpty = (v: unknown): boolean =>
  v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a value holds no words at all: a line, a row or a link not filled in yet. */
const isBlank = (v: unknown): boolean =>
  v === undefined ||
  v === "" ||
  (Array.isArray(v) && v.every(isBlank)) ||
  (isRecord(v) && Object.values(v).every(isBlank));

/**
 * A value as it is written: words without spaces at either end, and the lines, rows and links not
 * filled in yet left out (they stay in the form). Markdown is written as typed.
 */
const tidy = (spec: FieldSpec, value: unknown): unknown => {
  if (spec.type === "markdown") return value;
  const clean = (v: unknown): unknown => {
    if (typeof v === "string") return v.trim();
    if (Array.isArray(v)) return v.filter((x) => !isBlank(x)).map(clean);
    if (isRecord(v))
      return Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => !isBlank(x))
          .map(([k, x]) => [k, clean(x)]),
      );
    return v;
  };
  return clean(value);
};

/**
 * The fields, by id, that name a file the site can't show, with why: a file by a number the
 * page's media.yaml lacks or keeps a draft (a field takes a number where its words become one), or
 * a site picture by a key no shown picture has. A group's own fields are looked in too.
 */
const fileProblems = (
  spec: FieldSpec,
  value: unknown,
  files: readonly number[] | undefined,
  pictures: ReadonlyMap<string, string> | undefined,
): [string, string][] => {
  if (spec.type === "group" && isRecord(value))
    return (spec.fields ?? []).flatMap((f) =>
      fileProblems(f, value[f.path.at(-1) as string], files, pictures),
    );
  if (spec.type === "text" && typeof value === "number" && !(files ?? []).includes(value))
    return [[spec.id, noFileWords(value)]];
  // A site picture by its key: one the site shows, once the keys are read.
  if (spec.type === "picture" && typeof value === "string" && pictures && !pictures.has(value))
    return [[spec.id, noPictureWords(value)]];
  return [];
};

/** A value held in the form: one the site refuses, or one with lines not filled in yet. */
interface Held {
  readonly path: readonly string[];
  readonly value: unknown;
  readonly written: unknown;
  readonly refused: boolean;
  /** Refused by a rule across the facts (a project needs a build, a design or code). */
  readonly whole?: boolean;
}

/** Where a field sits on an entry's screen: its card, the kind's own details, its files, or settings. */
export type FactGroupId = "card" | "details" | "files" | "settings";

/** One group of an entry's fields, and what it shows around them. */
export interface FactGroup {
  readonly id: FactGroupId;
  readonly label: string;
  readonly before?: ReactNode;
  readonly after?: ReactNode;
}

/** The fields that take a whole line beside others: words over lines, lists, chips and tables. */
const WIDE = new Set<FieldSpec["type"]>([
  "markdown",
  "labels",
  "tags",
  "list",
  "pages",
  "names",
  "links",
  "group",
  "titles",
  "rows",
  "picture",
]);

/** Whether a field takes a whole line when the fields sit two to a line. */
export const isWide = (spec: FieldSpec): boolean => WIDE.has(spec.type);

/**
 * Which group a field sits in: its dates and priority on the card, links and pictures with the files, tags in
 * the page's settings, and the kind's own facts as its details.
 */
export const groupOf = (spec: FieldSpec): FactGroupId =>
  spec.id === "date" || spec.id === "until" || spec.id === "priority"
    ? "card"
    : spec.id === "tags"
      ? "settings"
      : spec.type === "links" || spec.type === "picture"
        ? "files"
        : "details";

/** The form for a page's facts, given its kind's fields and the settings. */
export const FactsForm = ({
  fields,
  site,
  kind,
  doc,
  files,
  save,
  groups,
  toFill,
  guesses,
}: {
  readonly fields: readonly FieldSpec[];
  readonly site: Site;
  readonly kind: string;
  /** The page document as page.yaml holds it. */
  readonly doc: Short;
  /** The numbers of the page's own files the site shows, which a fact may name. */
  readonly files?: readonly number[] | undefined;
  readonly save: EditorProps["save"];
  /**
   * The groups the fields are laid out in, in order (see {@link groupOf}), each with what it shows
   * before and after its fields; none draws the fields in one run, as the kind lists them.
   */
  readonly groups?: readonly FactGroup[];
  /** A new draft's facts still to fill in or guessed, each shown so at its field. */
  readonly toFill?: readonly ToFill[] | undefined;
  /** A best guess for a field, by its id, shown beside it with Accept while the field says otherwise. */
  readonly guesses?: Readonly<Record<string, string>> | undefined;
}) => {
  const pictures = useContext(NamesContext)?.get("pictures");
  // Values held in the form, by field: shown as typed, and checked as they would be written.
  const [held, setHeld] = useState<ReadonlyMap<string, Held>>(new Map());
  const shown = useMemo(
    () => [...held.values()].reduce((d, h) => withValue(d, h.path, h.value), doc),
    [doc, held],
  );
  const checked = useMemo(
    () => [...held.values()].reduce((d, h) => withValue(d, h.path, h.written), doc),
    [doc, held],
  );
  // A value the site would refuse isn't written: the foot says so too.
  useUnsaved([...held.values()].filter((h) => h.refused).length);
  const errors = useMemo(() => {
    // The site's messages, said plainly: never zod's own words.
    const found = new Map(
      [...checkFacts(kindNamed(kind), site, checked)].map(([k, m]) => [k, plainly(m)]),
    );
    for (const spec of fields) {
      const refused = held.get(spec.id)?.refused === true;
      for (const [id, problem] of fileProblems(spec, valueAt(checked, spec.path), files, pictures))
        // A group's own field says Not saved itself; the field held says it as it is drawn.
        if (!found.has(id))
          found.set(id, refused && id !== spec.id ? `${FIELD_WORDS.refused} ${problem}` : problem);
    }
    return found;
  }, [kind, site, checked, fields, files, held, pictures]);

  const change = (spec: FieldSpec, value: unknown): void => {
    const written = tidy(spec, value);
    const problems = checkFacts(kindNamed(kind), site, withValue(checked, spec.path, written));
    // A rule across the facts refuses the change that breaks it; one broken before (by hand)
    // leaves other changes free, so it can be put right.
    const whole = problems.has("") && problems.get("") !== errors.get("");
    const refused =
      Boolean(problems.get(spec.id)) ||
      whole ||
      fileProblems(spec, written, files, pictures).length > 0 ||
      (spec.required && isEmpty(written));
    setHeld((was) => {
      const now = new Map(was);
      if (refused || JSON.stringify(written) !== JSON.stringify(value))
        now.set(spec.id, { path: spec.path, value, written, refused, ...(whole && { whole }) });
      else now.delete(spec.id);
      return now;
    });
    // A line added but not filled in yet changes nothing in the file.
    const blankOnly =
      JSON.stringify(written) !== JSON.stringify(value) &&
      JSON.stringify(written) === JSON.stringify(valueAt(checked, spec.path));
    if (!refused && !blankOnly)
      save([{ path: [...spec.path], value: isEmpty(written) ? undefined : written }]);
  };

  const field = (spec: FieldSpec) => {
    // A fact still to fill in shows as nothing written yet, never its mark's words.
    const value = shownValue(valueAt(shown, spec.path));
    const refused = held.get(spec.id)?.refused === true;
    // A needed field emptied says so, in place of the site's word on a missing value.
    const error =
      spec.required && isEmpty(valueAt(checked, spec.path)) && (refused || errors.has(spec.id))
        ? neededWords(spec.label)
        : (errors.get(spec.id) ?? (held.get(spec.id)?.whole ? errors.get("") : undefined));
    const drawn = (
      <FillMark
        key={spec.id}
        fill={held.has(spec.id) ? undefined : fillAt(toFill, spec.path)}
        label={spec.label}
        save={save}
      >
        <Field
          spec={spec}
          value={value}
          onChange={(v) => change(spec, v)}
          error={error && (refused ? `${FIELD_WORDS.refused} ${error}` : error)}
          errors={errors}
        />
      </FillMark>
    );
    const guess = guesses?.[spec.id];
    const guessed =
      guess === undefined || value === guess ? (
        drawn
      ) : (
        <Fragment key={spec.id}>
          {drawn}
          <p className="field-guess">
            <Fill
              how="guess"
              value={guess}
              why={FIELD_WORDS.gearGuess}
              label={spec.label}
              onAccept={() => change(spec, guess)}
            />
          </p>
        </Fragment>
      );
    return groups ? (
      <div key={spec.id} className={isWide(spec) ? "k-span" : undefined}>
        {guessed}
      </div>
    ) : (
      guessed
    );
  };

  return (
    // Not a form element: each field writes as it changes, and a group's own parts (such as an
    // entry's Duplicate) are forms of their own, which a form can't hold.
    <div className={groups ? "fields facts-form" : "fields"}>
      <FillLine toFill={toFill} />
      {/* A rule broken in the file is said at the top; one a change would break, at that field. */}
      {errors.get("") && ![...held.values()].some((h) => h.whole) ? (
        <p className="field-error" role="alert">
          {errors.get("")}
        </p>
      ) : null}
      {groups
        ? groups.map((g) => {
            const own = fields.filter((f) => groupOf(f) === g.id);
            if (own.length === 0 && !g.before && !g.after) return null;
            return (
              <Group key={g.id} label={g.label}>
                {g.before}
                {own.length > 0 ? <div className="k-cols">{own.map(field)}</div> : null}
                {g.after}
              </Group>
            );
          })
        : fields.map(field)}
    </div>
  );
};

/** The Facts row's editor. */
export const Facts = ({ page, save, typing, onTyping }: EditorProps) => {
  const { site, pages, names, error } = useFormData();
  const guesses = useAlbumGear(page.kind === "album" ? albumOf(page.folder) : undefined, page.doc);
  const typingState = useMemo(() => ({ typing, onTyping }), [typing, onTyping]);
  const stager = useMemo(
    () => ({ address: page.address, stage: (file: File) => stagePicture(page.address, file) }),
    [page.address],
  );
  if (error) return <p className="quiet">{error}</p>;
  if (!site) return <p className="quiet">{FIELD_WORDS.loading}</p>;
  const kind = page.kind;
  const fields = kind ? specsOf(kindNamed(kind), site) : [];
  if (!kind || fields.length === 0) return <p className="quiet">{FIELD_WORDS.noFields}</p>;
  return (
    <TypingContext.Provider value={typingState}>
      <PagesContext.Provider value={pages}>
        <NamesContext.Provider value={names}>
          <StageContext.Provider value={stager}>
            <FactsForm
              fields={fields}
              site={site}
              kind={kind}
              doc={page.doc}
              files={page.files}
              save={save}
              groups={FACT_GROUPS}
              toFill={page.toFill}
              guesses={guesses}
            />
          </StageContext.Provider>
        </NamesContext.Provider>
      </PagesContext.Provider>
    </TypingContext.Provider>
  );
};

/** The Facts row's groups: its dates, the kind's own facts, its files, and its tags. */
const FACT_GROUPS: readonly FactGroup[] = [
  { id: "card", label: FIELD_WORDS.dates },
  { id: "details", label: FIELD_WORDS.details },
  { id: "files", label: FIELD_WORDS.files },
  { id: "settings", label: FIELD_WORDS.settings },
];
