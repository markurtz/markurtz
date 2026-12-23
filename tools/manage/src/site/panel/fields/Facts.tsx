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

import { useEffect, useMemo, useState } from "react";
import { kindNamed } from "@markurtz/content/kinds";
import { readSite, type Site } from "@markurtz/content/site";
import { type PageLink, readPages, readSettings, stagePicture } from "../api.ts";
import type { EditorProps } from "../registry.ts";
import { Field, PagesContext, StageContext } from "./Field.tsx";
import { checkFacts, type FieldSpec, type Short, specsOf, valueAt, withValue } from "./spec.ts";
import { TypingContext } from "./typed.tsx";
import { FIELD_WORDS, neededWords } from "./words.ts";

/** The settings and every page, read once for the form. */
const useFormData = (): { site?: Site; pages?: readonly PageLink[]; error?: string } => {
  const [data, setData] = useState<{ site?: Site; pages?: readonly PageLink[]; error?: string }>(
    {},
  );
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [file, pages] = await Promise.all([readSettings(), readPages()]);
        if (live) setData({ site: readSite(file.raw), pages });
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

/** A value held in the form: one the site refuses, or one with lines not filled in yet. */
interface Held {
  readonly path: readonly string[];
  readonly value: unknown;
  readonly written: unknown;
  readonly refused: boolean;
}

/** The form for a page's facts, given its kind's fields and the settings. */
export const FactsForm = ({
  fields,
  site,
  kind,
  doc,
  save,
}: {
  readonly fields: readonly FieldSpec[];
  readonly site: Site;
  readonly kind: string;
  /** The page document as page.yaml holds it. */
  readonly doc: Short;
  readonly save: EditorProps["save"];
}) => {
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
  const errors = useMemo(() => checkFacts(kindNamed(kind), site, checked), [kind, site, checked]);

  const change = (spec: FieldSpec, value: unknown): void => {
    const written = tidy(spec, value);
    const problems = checkFacts(kindNamed(kind), site, withValue(checked, spec.path, written));
    const refused = Boolean(problems.get(spec.id)) || (spec.required && isEmpty(written));
    setHeld((was) => {
      const now = new Map(was);
      if (refused || JSON.stringify(written) !== JSON.stringify(value))
        now.set(spec.id, { path: spec.path, value, written, refused });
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

  return (
    <form className="fields" onSubmit={(e) => e.preventDefault()} noValidate>
      {fields.map((spec) => {
        const value = valueAt(shown, spec.path);
        const refused = held.get(spec.id)?.refused === true;
        // A needed field emptied says so, in place of the site's word on a missing value.
        const error =
          spec.required && isEmpty(valueAt(checked, spec.path)) && (refused || errors.has(spec.id))
            ? neededWords(spec.label)
            : errors.get(spec.id);
        return (
          <Field
            key={spec.id}
            spec={spec}
            value={value}
            onChange={(v) => change(spec, v)}
            error={error && (refused ? `${FIELD_WORDS.refused} ${error}` : error)}
            errors={errors}
          />
        );
      })}
    </form>
  );
};

/** The Facts row's editor. */
export const Facts = ({ page, save, typing, onTyping }: EditorProps) => {
  const { site, pages, error } = useFormData();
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
        <StageContext.Provider value={stager}>
          <FactsForm fields={fields} site={site} kind={kind} doc={page.doc} save={save} />
        </StageContext.Provider>
      </PagesContext.Provider>
    </TypingContext.Provider>
  );
};
