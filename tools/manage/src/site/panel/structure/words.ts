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
  moveHelp:
    "Space or Enter picks the row up; the arrow keys move it, Space or Enter puts it down, Escape puts it back. Alt with an arrow key moves it at once.",
  lifted: (name: string): string =>
    `${name} picked up. Move it with the arrow keys, then press Space or Enter.`,
  placed: (name: string, where: string): string => `${name}: ${where}.`,
  putBack: (name: string): string => `${name} put back where it was.`,
  before: (name: string): string => `before ${name}`,
  atEnd: "at the end",
  moveUp: "Move up",
  moveDown: "Move down",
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
  cards: "Cards, in order",
  cardsNone: "No cards yet: add one below.",
  takeOff: (title: string): string => `Take ${title} off`,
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
  byHandHelp: "Starts from the cards shown now, to reorder, take off or add to.",
  narrowed: "Narrowed to",
  filters: "Filters on the list",
  filtersHelp: "The groups the site's Filters offer, in this order.",
  // A list page's entries.
  picks: (n: number, noun: string): string => `${n} ${noun}`,
  every: (noun: string): string => `Every one of the ${noun}`,
  roles: "roles",
  schools: "schools",
  pages: "pages",
  orderHelp: "Drag to set their order. Listed newest first, the site keeps it within each year.",
  byDate: "Listed newest first, by date.",
  openPage: (title: string): string => `Go to ${title}`,
  table: "Table",
  tableHelp: "Every entry as a row. Edits write each entry's file at once.",
  tableTitle: "Title",
  tableDate: "Date",
  tablePin: "Pinned",
  tableDraft: "Draft",
  loadingEntries: "Reading the entries…",
  unreadEntries: "Couldn't read the entries",
  tableClash: "That entry changed outside the panel. It shows as it is now: make the change again.",
  noEntries: "None yet.",
  entryFacts: "Details",
} as const;
