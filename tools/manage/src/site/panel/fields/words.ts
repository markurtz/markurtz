// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the facts form, Toolkit, the recipe editor and Settings show, in one place.
 *
 * @module
 */

export const FIELD_WORDS = {
  facts: "Facts",
  dates: "Card",
  details: "Details",
  files: "Files",
  settings: "Page settings",
  none: "None",
  needed: "Needed",
  optional: "Optional",
  add: "Add",
  remove: "Remove",
  up: "Move up",
  down: "Move down",
  addLine: "Add a line",
  addPage: "Add a page",
  findPage: "Find a page by title",
  noPage: "No page matches.",
  noSuchPage: "No page has this address: remove it.",
  notOfKind: "The site can't list this page here: remove it.",
  addName: "Add from Toolkit",
  findName: "Find on Toolkit",
  noName: "Toolkit has no such name. Add it on Toolkit's page first.",
  notOnToolkit: "Toolkit has no such name, so the site can't build: remove it.",
  addLink: "Add a link",
  linkLabel: "Label",
  linkTo: "Web address or file number",
  linkShared: (label: string): string =>
    label
      ? `two links can't share the label ${label}. Give each its own.`
      : "each link needs a label of its own.",
  addTitle: "Add a title",
  titleWords: "Title",
  titleWhen: "When, if more than one",
  addRow: "Add a row",
  cell: "Cell",
  on: "On",
  noFields: "This page has no facts to edit.",
  refused: "Not saved:",
  loading: "Reading the settings…",
  gearGuess: "what the pictures on the site were taken with",
  dropPicture: "Drop a picture here, or choose one",
  staging: "Staging the picture…",
  sitePicture: "Or a site picture by its key, such as home/01",
  findTag: "Find a tag",
  addTag: "Tag",
  noTag: "No tag matches. Add it in Settings first.",
  notListed: "Not in the site's tag list, so the site can't build. Take it off.",
  notAChoice: "Not one of this fact's choices. Press to take it off.",
  noAlt: "It has no words yet, so it waits off the page: add them under Pictures.",
} as const;

/** The picture a field names by number. */
export const pictureWords = (n: number): string => `Picture ${n} of this page's own`;

/** What a staged picture still lacks, besides alt text. */
export const lacksWords = (gaps: readonly string[]): string =>
  `It has no ${gaps.join(" or ")} yet.`;

/** "Add Build", "Remove Build". */
export const addOne = (name: string): string => `Add ${name.toLowerCase()}`;
export const removeOne = (name: string): string => `Remove ${name.toLowerCase()}`;

/** "Line 2 of What I did", for a list's own controls. */
export const itemName = (list: string, n: number): string => `${list}, line ${n + 1}`;

/** A file named by number that the site can't show. */
export const noFileWords = (n: number): string =>
  `This page has no file ${n} the site shows: add it under Pictures, or give a web address.`;

/** A site picture named by a key no picture the site shows has. */
export const noPictureWords = (key: string): string =>
  `No picture the site shows has the key ${key}: drop one in, or pick a key from the list.`;

/** How many a finder shows, as it is searched. */
export const foundWords = (n: number): string => (n === 1 ? "1 found" : `${n} found`);

/** The button that opens a date's calendar. */
export const pickDay = (label: string): string => `Pick ${label.toLowerCase()} on a calendar`;

/** A required field left empty. */
export const neededWords = (label: string): string => `${label} is needed.`;

/** A new draft's facts still to fill in, and the guesses New made for it. */
export const TO_FILL = {
  fill: "To fill in",
  guess: "A guess",
  keep: "Keep",
  keepOf: (label: string): string => `Keep the guess for ${label}`,
  line: (fill: number, guesses: number): string =>
    [
      fill ? `${fill} ${fill === 1 ? "fact" : "facts"} to fill in` : "",
      guesses ? `${guesses} ${guesses === 1 ? "guess" : "guesses"} to check` : "",
    ]
      .filter(Boolean)
      .join(" · ") + " before this draft can go live",
} as const;
/**
 * zod's own messages, in the words the site's rules use: what the field takes ("a number"), as the
 * site says "a day the calendar has, such as 2024-02-29".
 */
const PLAIN: readonly [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Invalid input: expected (?:number|int).*/i, () => "a number"],
  [/^Invalid input: expected string.*/i, () => "words"],
  [/^Invalid input: expected boolean.*/i, () => "on or off"],
  [/^Invalid input: expected array.*/i, () => "one or more"],
  [
    /^Invalid (?:option|input): expected one of (.*)/i,
    (m) => `one of ${(m[1] ?? "").replaceAll('"', "").replaceAll("|", ", ")}`,
  ],
  [/^Invalid input$/i, () => "a value the site takes"],
  [/^Too small: expected string to have >=1 characters?$/i, () => "words"],
  [/^Too small: expected array to have >=(\d+) items?$/i, (m) => `at least ${m[1] as string}`],
  [/^Too small: expected number to be >=(-?[\d.]+)$/i, (m) => `${m[1] as string} or more`],
  [/^Too small: expected number to be >(-?[\d.]+)$/i, (m) => `more than ${m[1] as string}`],
  [/^Too big: expected number to be <=(-?[\d.]+)$/i, (m) => `${m[1] as string} or less`],
  [/^Too big: expected number to be <(-?[\d.]+)$/i, (m) => `less than ${m[1] as string}`],
  [
    /^Too big: expected string to have <=(\d+) characters?$/i,
    (m) => `${m[1] as string} characters at most`,
  ],
  [/^until is before date$/i, () => "a day on or after the date"],
];

/** A rule's message as the panel says it: zod's raw wording in the site's words, the rest as it is. */
export const plainly = (message: string): string => {
  for (const [re, say] of PLAIN) {
    const m = re.exec(message.trim());
    if (m) return say(m);
  }
  return message;
};
