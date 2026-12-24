// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace's words: its stages, its views' bar and bulk bar, its rows and tiles, one
 * picture, and its Publish stage. Short and plain; what a sentence would say is a hover.
 *
 * @module
 */

/** A count and its noun: `1 picture`, `3 pictures`. */
const n = (count: number, one: string, many = `${one}s`): string =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

export const WORKSPACE_WORDS = {
  workspace: "Pictures",
  stages: "Stages",
  stage: { choose: "Choose", fill: "Fill in", check: "Check" },
  stageHow: {
    choose: "Tick what goes on the site. Web copies are made as you go.",
    fill: "Add words, tags, places and times to the ticked pictures.",
    check: "See what goes up and what still needs you. Publish is in the foot.",
  },
  /** A client gallery's last stage: Send, to the client bucket. */
  sendStage: "Send",
  sendHow: "Put the photos in the client bucket, for the client.",
  chooseSays: (ticked: number): string => `${ticked.toLocaleString("en-US")} ticked`,
  fillSays: (needs: number): string =>
    needs ? `${needs.toLocaleString("en-US")} need you` : "All filled",
  checkSays: (up: number): string => (up ? `${up.toLocaleString("en-US")} go up` : "Nothing new"),
  folders: "Folders",
  making: "Making web copies…",
  copiesFailed: (why: string): string => `Web copies stopped: ${why}`,
  foldersHow: "Attach and detach folders",
  foldersScreen: {
    head: "Folders",
    how: "Every file in these folders, and in the folders inside them, shows in Choose. Only what you tick there goes up. Detach leaves the files where they are.",
  },

  chooseTools: "Show",
  shownByTick: "Show by tick",
  pick: { all: "All", ticked: "Ticked", unticked: "Not ticked" },
  chooseHow:
    "Only the pictures you tick go up. Stars, tags, people, camera and folder are here to narrow the list. Words, places and times are filled in on the next stage.",
  chooseSort: { day: "By day", rating: "By rating" },
  stars: "Stars",
  anyStars: "Any stars",
  starsAtLeast: (stars: number): string =>
    stars === 0
      ? "No stars"
      : stars === 5
        ? "\u2605\u2605\u2605\u2605\u2605"
        : `${"\u2605".repeat(stars)} and up`,
  people: "People",
  anyPerson: "Anyone",
  folder: "Folder",
  anyFolder: "Every folder",
  fillTools: "Show",
  shownByNeed: "Show by what they need",
  fillShown: { needs: "Needs you", guesses: "Guesses", done: "Done", all: "All" },
  fillHow:
    "Only ticked pictures are here. To take one off the site, use Untick in its menu, or go back to Choose.",

  views: "View",
  view: { list: "List", grid: "Grid", table: "Table", time: "Time and place" },
  groupBy: "Group by",
  group: { day: "Day", section: "Section", place: "Place", camera: "Camera", none: "None" },
  groupOff: "Time and place has a column per camera, with time going down",
  sortBy: "Sort",
  sort: { time: "Time", name: "Name", rating: "Rating", state: "What needs you" },
  camera: "Camera",
  anyCamera: "Any camera",
  tag: "Tag",
  anyTag: "Any tag",
  search: "Search",
  searchPictures: "Search pictures",

  allPictures: "All pictures",
  dayN: (i: number, day: string): string => `Day ${i} · ${day}`,
  noGroup: {
    day: "No time",
    section: "No section",
    place: "No place",
    camera: "No camera",
  },
  groupCount: (count: number): string => n(count, "picture"),
  groupActions: "Shift times, set place, tag all",
  shift: "Shift",
  shiftTimes: "Shift times",
  setPlace: "Set place",
  tagAll: "Tag all",
  selectGroup: (title: string): string => `Select ${title}`,

  selected: (count: number): string => `${count.toLocaleString("en-US")} selected`,
  selectHow:
    "Click a row to select it, \u21e7-click for a run, \u2318-click to add one. Select all is in the list's head. Esc clears.",
  clear: "Clear",
  words: "Words",
  tags: "Tags",
  place: "Place",
  shiftTime: "Shift time",
  tick: "Tick",
  untick: "Untick",
  clearSelection: "Clear selection",
  apply: "Apply",
  wordsFor: (count: number): string => `Words for ${n(count, "picture")}`,
  tagFor: (count: number): string => `Tag ${n(count, "picture")}`,

  picture: "Picture",
  time: "Time",
  what: "What",
  scene: "Scene",
  who: "Who",
  gear: "Gear",
  goesOn: "Goes on the site",
  select: (name: string): string => `Select ${name}`,
  tickOf: (name: string): string => `${name} goes on the site`,
  open: (name: string): string => `Open ${name}`,
  wordsOf: (name: string): string => `Words for ${name}`,
  wordsHow: "Alt text and caption in one",
  needed: (what: string): string => `${what} needed`,
  wordsNeeded: "Words needed",
  separateCaption: "Separate caption",
  separateHow: "A caption that differs from the words",
  caption: "Caption",
  addTag: "Add a tag",
  addTagTo: (name: string): string => `Add a tag to ${name}`,
  /** The tag picker. */
  tagRoot: "Tags under",
  anyRoot: "Any",
  tagFind: "Find or name a tag",
  tagsInUse: "Tags in use",
  tagCount: (count: number): string => `On ${n(count, "picture")} here`,
  newTag: (path: string): string => `New tag ${path}`,
  recentTags: "Recent",
  /** A tag on a picture, and its menu. */
  tagOf: (tag: string): string => `Tag ${tag}`,
  changeTag: "Change to…",
  changeTagTo: (tag: string): string => `Change ${tag} to`,
  moveTagTo: (root: string): string => `Move to ${root}`,
  renameEverywhere: "Rename everywhere…",
  renameEverywhereHow: "In Settings, under Tags",
  removeTagHere: "Remove",
  tagChanged: (was: string, now: string): string => `Tag ${was} changed to ${now}`,
  tagMoved: (tag: string, root: string): string => `Tag ${tag} moved to ${root}`,
  /** A plain keyword, outside Who, What and Scene. */
  keywords: "Keywords",
  keywordOf: (keyword: string): string => `Keyword ${keyword}`,
  fileUnder: (root: string): string => `File under ${root}`,
  keywordFiled: (keyword: string, root: string): string => `Keyword ${keyword} filed under ${root}`,
  noPlace: "No place",
  noTime: "No time",
  fromFile: "From the file",
  setByYou: "Set by you",
  gearHow: "From the file, matched to Toolkit",
  cover: "Cover",
  setCover: "Set as cover",
  unCover: "Take off as cover",
  coverAdd: "Add to the covers",
  usedIn: "Used in",
  usedCover: "Cover",
  crop: "The 16:9 card crop",
  filmOf: (name: string): string => `${name}, played from its file`,
  previous: "Previous",
  next: "Next",
  close: "Close",

  offWhy: {
    unticked: "Not ticked",
    unread: "This file can't be read",
    kind: "A kind of file this page doesn't take",
    leaving: "Unticked: leaves the site at Publish",
    site: "On the site only: attach its folder to untick it",
  },
  need: { time: "a time", zone: "a zone", place: "a place", words: "words" },
  needsWords: (needs: readonly string[]): string =>
    `Needs ${needs.length > 1 ? `${needs.slice(0, -1).join(", ")} and ${needs.at(-1) as string}` : needs[0]}`,
  needsRelease: (who: string): string => `Needs a release for ${who}`,
  /** A blocked picture's word at a glance: its first need, and how many more the hover names. */
  blockedShort: (first: string, more: number): string => (more ? `${first} +${more}` : first),
  needsOne: (need: string): string => `Needs ${need}`,
  needsReleaseShort: "Needs a release",
  needsExport: "Needs an export",
  blocked: "Blocked",

  none: "No pictures yet. Folders attaches one of yours.",
  noneShown: "None match. Clear filters to see every picture.",
  /** A section's, when it takes none of the page's pictures. */
  noneHere: "No pictures here yet.",
  reading: "Reading the pictures…",
  unread: (why: string): string => `The pictures can't be read: ${why}`,
  offline: (folders: readonly string[]): string => `Not plugged in: ${folders.join(", ")}`,

  heldEdit: (title: string): string => `${title}: saved for Publish`,
  wordsSet: (name: string): string => `Words of ${name}`,
  captionSet: (name: string): string => `Caption of ${name}`,
  tagAdded: (tag: string): string => `Tag ${tag} added`,
  tagRemoved: (tag: string): string => `Tag ${tag} removed`,
  ticked: (count: number): string => `${n(count, "picture")} ticked`,
  unticked: (count: number): string => `${n(count, "picture")} unticked`,

  noneTicked: "Nothing is ticked yet. Choose ticks what goes on the site.",
  notShown: (count: number): string => `${n(count, "file")} not shown`,
  pictureOpen: "The picture open",
  wordsPlaceholder: "What's in the picture",
  placeOf: (name: string): string => `Place of ${name}`,
  changePlace: (name: string, now: string): string => `Change the place of ${name}: ${now}`,
  addPlace: (name: string): string => `Add a place to ${name}`,
  timeOf: (name: string): string => `Time of ${name}`,
  changeTime: (name: string, now: string): string => `Change the time of ${name}: ${now}`,
  addTime: (name: string): string => `Add a time to ${name}`,
  editKind: (h: {
    readonly edit: {
      readonly set?: Readonly<Record<string, string>>;
      readonly clear?: readonly string[];
      readonly add?: readonly string[];
      readonly remove?: readonly string[];
    };
  }): string => {
    const facts = [...Object.keys(h.edit.set ?? {}), ...(h.edit.clear ?? [])];
    if (h.edit.add?.length || h.edit.remove?.length) return "Tags";
    if (facts.some((f) => f === "alt" || f === "caption")) return "Words";
    if (facts.some((f) => f === "taken" || f === "zone")) return "Times";
    if (facts.length) return "Places";
    return "Other edits";
  },
  checkHead: "Check",
  checkWhat: "What goes up",
  checkHow:
    "Nothing is edited here. A blocked picture opens Fill in on that picture. Publish is in the panel's foot.",
  picturesN: (count: number): string => n(count, "picture"),
  blockedCount: (count: number): string => `${n(count, "picture")}, off the site until filled in`,
  fillIn: "Fill in",
  fillInOn: (name: string): string => `Fill in ${name}`,
  fillInAll: (count: number): string => `Fill in all ${count.toLocaleString("en-US")}`,
  leavesSite: "Leaves the site",
  pageAndFiles: "Page and files",
  editsN: (count: number): string => n(count, "edit"),
  chooseList: "Pictures to choose from",
  fillList: "Ticked pictures to fill in",
  selectShown: "Select all shown",
  pictureMenu: (name: string): string => `${name}: more`,
  openPicture: "Open",
  closePicture: (name: string): string => `Close ${name}`,
  fieldOn: (fact: string, files: number): string => `${fact} set on ${n(files, "file")}`,
  missing: "File missing",
  missingHow: "Ticked, but its file is gone from its folder. It stays ticked until you untick it.",
  unreadable: "Can't be read",
  unreadableHow: "This file can't be read, so it can't go on the site.",
  tooSmall: "Too small",
  tooSmallHow: "Smaller than the site's smallest web copy: it would show blurred.",
  releaseFor: (people: readonly string[]): string =>
    `Names ${people.join(", ")}: check you have a release before a public page shows them`,
  starsN: (count: number): string => n(count, "star"),
  tickGroup: (title: string): string => `Tick ${title}`,
  untickGroup: (title: string): string => `Untick ${title}`,
  groupTicked: (count: number, on: number): string => `${n(count, "picture")} · ${on} ticked`,
  publishHead: "Publish",
  goesUp: "Goes up",
  newN: (count: number): string => `${count} new`,
  changedN: (count: number): string => `${count} changed`,
  originals: "Originals",
  originalsN: (edits: number, files: number): string =>
    `${n(edits, "edit")} to write into ${n(files, "file")}`,
  originalsNone: "No edits waiting",
  originalsHow: "Words, tags, places and times go into your original files at Publish",
  saveOriginals: "Save originals only",
  saveOriginalsHow: "Write the edits into the files without publishing",
  publishAll: "Publish",
  publishHow: "Writes the originals, then puts every page's changes live",
  discard: "Discard edits",
  discardHow: "Drop the edits waiting; the files stay as they are",
  discarded: "Edits discarded",
  discardSure: (edits: number): string => `Discard ${n(edits, "edit")}?`,
  keep: "Keep",
  blockedHead: "Blocked",
  writing: "Writing…",
  written: (files: number): string => `Written into ${n(files, "file")}`,
} as const;
