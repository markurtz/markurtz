// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Include: which files of a folder are part of an album, picked from a menu (every file, by
 * rating, by color label, by keyword, or the album's own rule) instead of typed. A color label
 * and a keyword each take one more choice; Custom keeps the typed rule for combinations.
 *
 * @module
 */

import { useId, useState } from "react";
import { type MenuItem, MenuButton } from "../shared/Menu.tsx";

/** The color labels Lightroom gives a file. */
export const LABELS = ["Red", "Yellow", "Green", "Blue", "Purple"] as const;

/** A choice of the Include menu. */
export type IncludeKind =
  | "album"
  | "default"
  | "every"
  | "3"
  | "4"
  | "label"
  | "keyword"
  | "custom";

/** A rule as the menu shows it: its choice, and the label, keyword or typed rule it takes. */
export interface Include {
  readonly kind: IncludeKind;
  readonly value: string;
}

/** The choices, in the menu's order. */
export const INCLUDE_KINDS: readonly IncludeKind[] = [
  "every",
  "3",
  "4",
  "label",
  "keyword",
  "album",
  "default",
  "custom",
];

/** Each choice: its name and its help line. */
export const INCLUDE_WORDS: Readonly<Record<IncludeKind, readonly [string, string]>> = {
  every: ["Every file", "Every picture and film in the folder."],
  "3": ["Rated 3 stars or more", "Files you rated 3, 4 or 5 stars in Lightroom."],
  "4": ["Rated 4 stars or more", "Files you rated 4 or 5 stars in Lightroom."],
  label: ["With a color label", "Files with the color label you choose next."],
  keyword: ["With a keyword", "Files with the keyword you type next."],
  album: ["The album's rule", "Uses the setting in the album's Details."],
  default: ["Site default", "The rule an album takes when it sets none of its own."],
  custom: ["Custom", "A typed rule, for combinations such as 4+ stars, not private."],
};

/** The help line under Custom's box: what a rule is made of. */
export const CUSTOM_HELP =
  'Parts joined by commas: "3+ stars", "label Red", "keyword birds", "not private".';

/** A rule's words as the menu reads them; anything it has no choice for is Custom. */
export const includeOf = (rule: string | undefined): Include => {
  if (rule === undefined || !rule.trim()) return { kind: "album", value: "" };
  const text = rule.trim();
  if (/^every file$/i.test(text)) return { kind: "every", value: "" };
  const stars = /^([34])\+ ?stars?$/i.exec(text);
  if (stars) return { kind: stars[1] as "3" | "4", value: "" };
  const label = /^label (\w+)$/i.exec(text);
  const named = label && LABELS.find((l) => l.toLowerCase() === label[1]?.toLowerCase());
  if (named) return { kind: "label", value: named };
  const keyword = /^keyword ([^,]+)$/i.exec(text);
  if (keyword) return { kind: "keyword", value: (keyword[1] as string).trim() };
  return { kind: "custom", value: text };
};

/**
 * The rule a choice writes: none for the album's rule or the site's default, and none while its
 * value is still blank.
 */
export const ruleOf = (include: Include): string | undefined | null => {
  const value = include.value.trim();
  switch (include.kind) {
    case "album":
    case "default":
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

/** The choice in words, as the button and a folder's line show it. */
export const includeText = (include: Include): string => {
  const [name] = INCLUDE_WORDS[include.kind];
  if (include.kind === "label" && include.value) return `${include.value} label`;
  if (include.kind === "keyword" && include.value) return `Keyword ${include.value}`;
  if (include.kind === "custom" && include.value) return include.value;
  return name;
};

/**
 * The Include field: the menu, and the one more choice a color label, keyword or Custom takes.
 *
 * @param rule The folder's rule now; none for the album's.
 * @param albumRule The album's own rule in words, shown under The album's rule.
 * @param onChange Called with the rule to write (none for the album's) once the choice is whole.
 * @param album Whether the album's rule is a choice: the album's own Details have none to defer to.
 * @param siteRule The site's default rule in words, offered as Site default where the album's rule
 *   isn't: an album that sets no rule of its own takes it.
 */
export const IncludeField = (props: {
  readonly rule: string | undefined;
  readonly albumRule?: string | undefined;
  readonly onChange: (rule: string | undefined) => void;
  readonly album?: boolean;
  readonly siteRule?: string | undefined;
  readonly disabled?: boolean;
  /** The line under the menu; a folder's unless set. */
  readonly help?: string;
}) => {
  const id = useId();
  const offerAlbum = props.album !== false;
  const offerDefault = !offerAlbum && props.siteRule !== undefined;
  const read = includeOf(props.rule);
  // No rule set is the album's rule for a folder, and the site's default for an album.
  const now: Include =
    read.kind === "album" && offerDefault ? { kind: "default", value: "" } : read;
  // A choice that needs one more part waits here until it has it.
  const [picked, setPicked] = useState<Include>(now);
  const [typed, setTyped] = useState(now.value);
  const kinds = INCLUDE_KINDS.filter(
    (k) => (k !== "album" || offerAlbum) && (k !== "default" || offerDefault),
  );
  const pick = (kind: IncludeKind): void => {
    const next = { kind, value: kind === picked.kind ? picked.value : "" };
    setPicked(next);
    setTyped(next.value);
    const rule = ruleOf(next);
    if (rule !== null) props.onChange(rule);
  };
  const items: MenuItem[] = kinds.map((k) => ({
    label: INCLUDE_WORDS[k][0],
    help:
      k === "album" && props.albumRule
        ? `${INCLUDE_WORDS.album[1]} Now: ${props.albumRule}.`
        : k === "default" && props.siteRule
          ? `${INCLUDE_WORDS.default[1]} Now: ${props.siteRule}.`
          : INCLUDE_WORDS[k][1],
    checked: picked.kind === k,
    onSelect: () => pick(k),
  }));
  const apply = (): void => {
    setPicked({ kind: picked.kind, value: typed.trim() });
    const rule = ruleOf({ kind: picked.kind, value: typed });
    if (rule !== null && rule !== props.rule) props.onChange(rule);
  };
  return (
    <div className="field include">
      <span className="field-label" aria-hidden="true">
        Include
      </span>
      <MenuButton
        label={`Include: ${includeText(picked)}`}
        className="btn btn--sm include-button"
        items={items}
        width={320}
      >
        <span className="truncate">{includeText(picked)}</span>
        <span className="caret" aria-hidden="true" />
      </MenuButton>
      <small className="field-help">
        {props.help ?? "Which of this folder's files to include."}
      </small>
      {picked.kind === "label" && (
        <fieldset className="include-more">
          <legend className="vh">Color label</legend>
          {LABELS.map((l) => (
            <button
              key={l}
              type="button"
              className="label-pick"
              data-label={l.toLowerCase()}
              aria-pressed={picked.value === l}
              disabled={props.disabled}
              onClick={() => {
                setPicked({ kind: "label", value: l });
                props.onChange(`label ${l}`);
              }}
            >
              {l}
            </button>
          ))}
        </fieldset>
      )}
      {(picked.kind === "keyword" || picked.kind === "custom") && (
        // A fieldset, not a form: Include sits inside the Details and New album forms, and a form
        // in a form would send theirs too.
        <fieldset className="include-more">
          <legend className="vh">{picked.kind === "keyword" ? "Keyword" : "Custom rule"}</legend>
          <input
            aria-label={picked.kind === "keyword" ? "Keyword" : "Rule"}
            aria-describedby={picked.kind === "custom" ? `${id}-custom` : undefined}
            value={typed}
            placeholder={picked.kind === "keyword" ? "birds" : "4+ stars, not private"}
            disabled={props.disabled}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              // Enter applies, as Apply does; not while a word is still being composed.
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (typed.trim() && typed.trim() !== now.value) apply();
            }}
          />
          <button
            type="button"
            className="btn btn--sm"
            disabled={props.disabled || !typed.trim() || typed.trim() === now.value}
            onClick={apply}
          >
            Apply
          </button>
          {picked.kind === "custom" && (
            <small id={`${id}-custom`} className="field-help">
              {CUSTOM_HELP}
            </small>
          )}
        </fieldset>
      )}
    </div>
  );
};
