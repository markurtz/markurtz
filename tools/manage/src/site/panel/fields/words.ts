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
      guesses ? `${guesses} ${guesses === 1 ? "guess" : "guesses"} to keep or change` : "",
    ]
      .filter(Boolean)
      .join(" · ") + " before this draft can go live",
} as const;
