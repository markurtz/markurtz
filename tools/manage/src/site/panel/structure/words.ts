// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the page's structure shows: moving rows, adding them, the section, words and cards
 * screens, the picker, a list page's entries and the Table.
 *
 * @module
 */

export const STRUCTURE = {
  move: (name: string): string => `Move ${name}`,
  top: "Top",
  body: "Body",
  loose: "Rows",
  media: "Pictures",
  sitePictures: "Site pictures",
  art: "Top",
  artDrawn: "Page art",
  artWhy: "Home and section pages open with their drawn art.",
  edit: "Edit",
  page: "page",
  rowsIn: (n: number): string => (n === 0 ? "" : n === 1 ? "1 row" : `${n} rows`),
  locked: (page: string): string => `Every ${page} has this part, where it is`,
  moveUp: "Move up",
  moveDown: "Move down",
  movedUp: (name: string): string => `${name} moved up.`,
  movedDown: (name: string): string => `${name} moved down.`,
  remove: "Remove",
  removeSection: (rows: number): string =>
    rows === 0
      ? "Takes out this section's heading."
      : `Takes out this section and the ${rows === 1 ? "row" : `${rows} rows`} under it.`,
  removeRow: "Takes out this row.",
  removeGo: (rows: number): string => (rows === 1 ? "Remove it" : `Remove ${rows} rows`),
  cancel: "Cancel",
  add: "Add a row",
  addSection: "Section",
  addWords: "Section of words",
  addText: "Text",
  addNote: "Note",
  addCards: "Cards",
  addCardsOf: (words: string): string => `Section of ${words}`,
  fixed: "Where this page needs it: it stays.",
  // The section screen.
  sectionTitle: "Title",
  sectionTitleHelp: "The heading, and its jump link.",
  rowsUnder: (n: number): string =>
    n === 0 ? "Nothing under it yet." : n === 1 ? "1 row under it." : `${n} rows under it.`,
  from: "From",
  to: "To",
  places: "Places",
  placesHelp: "Pictures taken at these places, one per line.",
  byRule: "Pictures by",
  // The words screen.
  words: "Words",
  wordsHelp: "Markdown. The site redraws as you pause typing.",
  bold: "Bold",
  italic: "Italic",
  link: "Link",
  list: "List",
  tip: "Set apart as a tip",
  width: "Width",
  widthWords: (n: number): string => (n === 1 ? "1 column" : `${n} columns`),
  held: "To confirm",
  heldHelp: "Words held for you to check: confirm keeps them, remove takes them out.",
  confirm: "Confirm",
  removeHeld: "Remove",
  // The cards screen.
  cardWords: (title: string): string => `Words on ${title}'s card`,
  cardWordsHelp: "Left empty, the card shows the page's summary.",
  draft: "Draft",
  draftHelp: "A draft: the built site leaves this card out.",
  missing: "Not found",
  missingHelp: "No page has this address: the build fails until it is taken off.",
  addCard: "Add a card",
  addCardHelp: "Search by title. Newest first; the ones already here are marked.",
  picked: "Picked",
  pickNone: "Nothing matches.",
  more: "See all link",
  moreWords: "Words",
  moreAddress: "Address",
  moreHelp: "Shown under the cards. Leave the words empty for none.",
  ruleOf: (noun: string): string => `Every one of the ${noun}`,
  limit: "How many",
  limitHelp: "Left empty, every one shows.",
  byHand: "Pick by hand",
  narrowed: "Narrowed to",
  filters: "Filters on the list",
  filtersHelp: "The groups the site's Filters offer, in this order.",
  // A list page's entries.
  picks: (n: number, noun: string): string => `${n} ${noun}`,
  every: (noun: string): string => `Every one of the ${noun}`,
  roles: "roles",
  schools: "schools",
  pages: "pages",
  loadingEntries: "Reading the entries…",
  unreadEntries: "Couldn't read the entries",
  noEntries: "None yet.",
} as const;
