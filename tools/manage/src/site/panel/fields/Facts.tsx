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
import { type PageLink, readPages, readSettings } from "../api.ts";
import type { EditorProps } from "../registry.ts";
import { Field, PagesContext } from "./Field.tsx";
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
  // Values refused, by field: kept in the form (and checked with the rest) until they pass.
  const [held, setHeld] = useState<
    ReadonlyMap<string, { path: readonly string[]; value: unknown }>
  >(new Map());
  const shown = useMemo(
    () => [...held.values()].reduce((d, h) => withValue(d, h.path, h.value), doc),
    [doc, held],
  );
  const errors = useMemo(() => checkFacts(kindNamed(kind), site, shown), [kind, site, shown]);

  const change = (spec: FieldSpec, value: unknown): void => {
    const next = withValue(shown, spec.path, value);
    const problems = checkFacts(kindNamed(kind), site, next);
    const own = problems.get(spec.id);
    if (own || (spec.required && isEmpty(value))) {
      setHeld((was) => new Map(was).set(spec.id, { path: spec.path, value }));
      return;
    }
    setHeld((was) => {
      const now = new Map(was);
      now.delete(spec.id);
      return now;
    });
    save([{ path: [...spec.path], value: isEmpty(value) ? undefined : value }]);
  };

  return (
    <form className="fields" onSubmit={(e) => e.preventDefault()} noValidate>
      {fields.map((spec) => {
        const value = valueAt(shown, spec.path);
        const refused = held.has(spec.id);
        // A needed field emptied says so, in place of the site's word on a missing value.
        const error =
          spec.required && isEmpty(value) && (refused || errors.has(spec.id))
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
  if (error) return <p className="quiet">{error}</p>;
  if (!site) return <p className="quiet">{FIELD_WORDS.loading}</p>;
  const kind = page.kind;
  const fields = kind ? specsOf(kindNamed(kind), site) : [];
  if (!kind || fields.length === 0) return <p className="quiet">{FIELD_WORDS.noFields}</p>;
  return (
    <TypingContext.Provider value={typingState}>
      <PagesContext.Provider value={pages}>
        <FactsForm fields={fields} site={site} kind={kind} doc={page.doc} save={save} />
      </PagesContext.Provider>
    </TypingContext.Provider>
  );
};
