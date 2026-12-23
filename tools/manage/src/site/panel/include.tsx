// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Include: which files of a page's folders go on it, picked rather than typed: every file, by
 * stars, by color label, by keyword, or the rule above it. A color label and a keyword take one
 * more choice; Custom keeps a typed rule for combinations. A page sets its own rule (none takes
 * the site's default); a folder can set its own over the page's.
 *
 * @module
 */

import { useEffect, useId, useRef, useState } from "react";
import { INCLUDE_WORDS as W } from "./words.ts";

/** The color labels Lightroom gives a file. */
export const LABELS = ["Red", "Yellow", "Green", "Blue", "Purple"] as const;

/** A choice of Include. */
export type IncludeKind = "above" | "every" | "3" | "4" | "label" | "keyword" | "custom";

/** A rule as Include shows it: its choice, and the label, keyword or typed rule it takes. */
export interface Include {
  readonly kind: IncludeKind;
  readonly value: string;
}

/** The choices, in the order offered. */
export const INCLUDE_KINDS: readonly IncludeKind[] = [
  "every",
  "3",
  "4",
  "label",
  "keyword",
  "above",
  "custom",
];

/** A rule's words as Include reads them; anything it has no choice for is Custom. */
export const includeOf = (rule: string | undefined): Include => {
  if (rule === undefined || !rule.trim()) return { kind: "above", value: "" };
  const text = rule.trim();
  if (/^every file$/i.test(text)) return { kind: "every", value: "" };
  const stars = /^([34])\+ ?stars?$/i.exec(text);
  if (stars) return { kind: stars[1] as "3" | "4", value: "" };
  const label = /^label (\w+)$/i.exec(text);
  const named = LABELS.find((l) => l.toLowerCase() === label?.[1]?.toLowerCase());
  if (named) return { kind: "label", value: named };
  const keyword = /^keyword ([^,]+)$/i.exec(text);
  if (keyword) return { kind: "keyword", value: (keyword[1] as string).trim() };
  return { kind: "custom", value: text };
};

/**
 * The rule a choice writes: none for the rule above, and null while the value it needs is blank.
 */
export const ruleOf = (include: Include): string | undefined | null => {
  const value = include.value.trim();
  switch (include.kind) {
    case "above":
      return undefined;
    case "every":
      return "every file";
    case "3":
    case "4":
      return `${include.kind}+ stars`;
    case "label":
      return value ? `label ${value}` : null;
    case "keyword":
      return value ? `keyword ${value}` : null;
    default:
      return value || null;
  }
};

/**
 * The Include field: a menu of choices, and the one more a color label, keyword or Custom takes.
 *
 * @param rule The rule set now; none when it takes the one above.
 * @param above The rule above in words: the page's for a folder, the site's default for a page.
 * @param page Whether it is the page's own rule, whose rule above is the site's default.
 * @param onChange Called with the rule to write (none for the one above) once the choice is whole;
 *   answers whether it was written, and the field goes back to the rule set when it wasn't.
 */
export const IncludeField = ({
  rule,
  above,
  page = false,
  busy,
  onChange,
}: {
  readonly rule: string | undefined;
  readonly above: string | undefined;
  readonly page?: boolean;
  readonly busy: boolean;
  readonly onChange: (rule: string | undefined) => Promise<boolean>;
}) => {
  const id = useId();
  const now = includeOf(rule);
  // A choice that needs one more part waits here until it has it.
  const [picked, setPicked] = useState<Include>(now);
  const [typed, setTyped] = useState(now.value);
  // The rule this field last sent: read back, it is already shown, and a choice made since stays.
  const sent = useRef<string | undefined>(rule);
  // A rule written elsewhere shows as it is.
  useEffect(() => {
    if (rule === sent.current) return;
    sent.current = rule;
    const read = includeOf(rule);
    setPicked(read);
    setTyped(read.value);
  }, [rule]);
  const send = (next: Include): void => {
    const out = ruleOf(next);
    if (out === null || out === rule || busy) return;
    sent.current = out;
    void onChange(out).then((written) => {
      if (written) return undefined;
      sent.current = rule;
      const back = includeOf(rule);
      setPicked(back);
      setTyped(back.value);
      return undefined;
    });
  };
  const pick = (kind: IncludeKind): void => {
    // The menu changes only to another choice, which starts with nothing more given.
    const next = { kind, value: "" };
    setPicked(next);
    setTyped("");
    send(next);
  };
  const aboveWords = page ? W.siteDefault : W.pageRule;
  const more = picked.kind === "keyword" || picked.kind === "custom";
  const apply = (): void => {
    const next = { kind: picked.kind, value: typed.trim() };
    setPicked(next);
    send(next);
  };
  return (
    <div className="include">
      <label className="include-pick">
        <span>{page ? W.pageLabel : W.folderLabel}</span>
        <select
          value={picked.kind}
          aria-describedby={`${id}-help`}
          onChange={(e) => pick(e.target.value as IncludeKind)}
        >
          {INCLUDE_KINDS.map((k) => (
            <option key={k} value={k}>
              {k === "above" ? aboveWords : W.kinds[k]}
            </option>
          ))}
        </select>
      </label>
      <small id={`${id}-help`} className="quiet">
        {picked.kind === "above"
          ? W.aboveNow(aboveWords, above)
          : picked.kind === "custom"
            ? W.customHelp
            : W.help[picked.kind]}
      </small>
      {picked.kind === "label" ? (
        <fieldset className="include-more">
          <legend>{W.label}</legend>
          {LABELS.map((l) => (
            <button
              key={l}
              type="button"
              className="chip"
              aria-pressed={picked.value === l}
              onClick={() => {
                setPicked({ kind: "label", value: l });
                send({ kind: "label", value: l });
              }}
            >
              {l}
            </button>
          ))}
        </fieldset>
      ) : null}
      {more ? (
        <div className="include-more">
          <label className="include-pick">
            <span>{picked.kind === "keyword" ? W.keyword : W.custom}</span>
            <input
              value={typed}
              placeholder={picked.kind === "keyword" ? "birds" : "4+ stars, not private"}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                // Enter applies, as Apply does; not while a word is still being composed.
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                apply();
              }}
            />
          </label>
          <button
            type="button"
            className="action"
            aria-disabled={busy || !typed.trim()}
            onClick={() => {
              if (typed.trim()) apply();
            }}
          >
            {W.apply}
          </button>
        </div>
      ) : null}
    </div>
  );
};
