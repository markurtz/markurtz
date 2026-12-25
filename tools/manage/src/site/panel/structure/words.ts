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
  add: "Add a section",
  addPart: "Add to the page",
  addSection: "Section",
  addWords: "Section of words",
  addText: "Text",
  addNote: "Note",
  addCards: "Cards",
  addMap: "Map",
  addCardsOf: (words: string): string => `Section of ${words}`,
  fixed: "Where this page needs it: it stays.",
  // The section screen.
  sectionTitle: "Title",
  sectionTitleHelp: "The heading, and its jump link.",
  sectionDay: "Its pictures from",
  sectionBy: "Takes pictures by",
  byDay: "Day",
  byPlace: "Place",
  byTag: "Tag",
  noneBy: "None of the page's pictures has one yet.",
  sectionNeedsPictures:
    "Add pictures to the page first: a section takes them by day, place or tag.",
  rowsUnder: (n: number): string =>
    n === 0 ? "Nothing under it yet." : n === 1 ? "1 row under it." : `${n} rows under it.`,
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
  confirmHeld: (words: string): string => `Confirm ${words}`,
  removeHeldOne: (words: string): string => `Remove ${words}`,
  // The cards screen.
  cardWords: (title: string): string => `Words on ${title}'s card`,
  cardWordsHelp: "Left empty, the card shows the page's summary.",
  draft: "Draft",
  draftHelp: "A draft: the live site leaves this card out.",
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
  moreWordsBad: "The words can't hold a ] mark.",
  moreAddressBad: "The address can't hold a space or a ) mark.",
  ruleOf: (noun: string): string => `Every one of the ${noun}`,
  limit: "How many",
  limitHelp: "Left empty, every one shows.",
  limitHelpHome: "Left empty, Home shows the newest 3.",
  limitBad: "Give a whole number above zero, or leave it empty.",
  byHand: "Pick by hand",
  narrowed: "Narrowed to",
  filters: "Filters on the list",
  filtersHelp: "The groups the site's Filters offer, in this order.",
  // A list page's entries.
  picks: (n: number, noun: string): string => `${n} ${noun}`,
  every: (noun: string): string => `Every one of the ${noun}`,
  upTo: (n: number, noun: string): string => `Up to ${n} of the ${noun}`,
  roles: "roles",
  schools: "schools",
  pages: "pages",
  loadingEntries: "Reading the entries…",
  unreadEntries: "Couldn't read the entries",
  noEntries: "None yet.",
} as const;

/** Every word of a page's sections as filters over its pictures, its closing card and its top. */
export const SECTIONS = {
  rest: "Everything else",
  untitled: "Untitled section",
  pictures: (n: number): string => (n === 1 ? "1 picture" : `${n} pictures`),
  restWhy: "Always last: every picture no section above took.",
  hidden: "Hidden",
  takes: "Takes",
  restHidden: "Hidden: these pictures are left off the page.",
  hide: "Hide on the page",
  show: "Show on the page",
  blocked: (n: number): string => `${n} blocked`,
  unread: (why: string): string => `The pictures can't be read: ${why}`,
  tryAgain: "Try again",
  earlier: (n: number): string => `${n} taken earlier`,
  splitDay: "Split by day",
  splitPlace: "Split by place",
  // A rule's chips.
  when: "When",
  span: (from: string, to: string): string => `${from} – ${to}`,
  from: (when: string): string => `From ${when}`,
  to: (when: string): string => `Until ${when}`,
  place: "Place",
  who: "Who",
  what: "What",
  scene: "Scene",
  camera: "Camera",
  photos: "Photos",
  films: "Films",
  picked: (n: number): string => `Picked · ${n}`,
  pickedTitle: "Picked by hand, on top of the rules",
  noRule: "No rules yet",
} as const;

/** Every word of a section's screen on a page with pictures. */
export const SECTION_SCREEN = {
  title: "Title",
  layout: "Layout",
  layoutTip: "How this section's pictures sit on the page.",
  grid: "Grid",
  row: "Row",
  wide: "Wide",
  map: "Map",
  takes: "Takes",
  addRule: "Add a rule",
  addDay: "Day or time",
  addPlace: "Place",
  addTag: "Tag",
  close: "Close",
  from: "From",
  to: "To",
  addSpan: "Add",
  badWhen: "Give a day or a time, such as 2024-12-24 or 2024-12-24T18:00.",
  endsBefore: "To is before From.",
  nothingToPick: "None of the pictures has one yet.",
  noRule: "No rules yet: add one, or pick by hand.",
  picksOnly: "Pick its pictures by hand.",
  matched: (n: number): string => `${n} match here`,
  earlier: (n: number): string => `${n} matched an earlier section`,
  firstMatch: "Pictures go to the first section whose rules they match.",
  inside: "Words in this section",
  addInside: "Add words, a note or a map",
  words: "Words",
  note: "Note",
  mapSays: "A route map of this section's places.",
  addIt: "Add",
  cancel: "Cancel",
  nothingInside: "No words yet.",
  itsPictures: "Its pictures",
  pickByHand: "Pick by hand",
  donePicking: "Done",
  pickOne: (name: string): string => `In this section: ${name}`,
  byRule: "Taken by the rule",
  notOnSite: "Picked once it is on the site",
  unsent: "Not on the site yet",
  noPictures: "No pictures yet.",
  reading: "Reading the pictures…",
} as const;

/** The words of Top's Layout and cover screen. */
export const TOP = {
  layout: "Layout",
  layoutTip: "How the page opens: its cover behind the title, beside it, a film, or no cover.",
  covers: "Covers",
  choose: "Choose covers",
  done: "Done",
  first: "Card",
  firstTip:
    "The first cover is the page's card and its link preview. More covers fade in turn at the top.",
  makeFirst: (name: string) => `Make ${name} the card`,
  makeFirstTip: "Make this the card",
  takeOff: (name: string) => `Take ${name} off the covers`,
  takeOffTip: "Take off the covers",
  noCovers: "No covers chosen: the page opens with its first picture.",
  noneTicked: "No picture is ticked for this page yet.",
  coverOne: (name: string) => `Cover ${name}`,
  notOnSite: "A cover once it is on the site",
  unsent: "Not on the site yet",
  reading: "Reading the pictures…",
} as const;

/** The suggestions' words: what an album's pictures would add outside its page. */
export const SUGGEST = {
  title: "Suggested",
  why: "New tags and gear from these pictures. Nothing changes until you add one.",
  tags: "New tags",
  gear: "New gear",
  addList: "Add to the site's list",
  addToolkit: "Add to Toolkit",
  noHome: "Toolkit has no group for it yet: add it on Toolkit's page.",
  goesTo: (to: string): string => `Toolkit › ${to}`,
  onPictures: (n: number): string => (n === 1 ? "on 1 picture" : `on ${n} pictures`),
  /** What an Add did, said once it is done: "Added What › Animals › Penguins to the site's list". */
  added: (what: string, where: string): string => `Added ${what} to ${where}`,
  siteList: "the site's list",
} as const;

/** A tag, a camera or a lens, by itself: "What › Animals › Penguins", "RF100-500mm". */
export const offerName = (words: string): string => {
  const at = words.indexOf(": ");
  return at < 0 ? words : words.slice(at + 2);
};

/** The group names a tag reads with. */
const GROUP_WORDS: Readonly<Record<string, string>> = { who: "Who", what: "What", scene: "Scene" };

/** A tag to suggest, in words: "New tag: What › Animals › Penguins". */
export const tagWords = (tag: string): string => {
  const [group = "", ...path] = tag.split("|");
  return `New tag: ${[GROUP_WORDS[group] ?? group, ...path].join(" › ")}`;
};

/** A camera or lens to suggest, in words: "New lens: RF100-500mm". */
export const gearWords = (kind: "camera" | "lens", name: string): string =>
  `${kind === "camera" ? "New camera" : "New lens"}: ${name}`;
