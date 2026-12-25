// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the panel's frame shows, in one place.
 *
 * @module
 */

import type { Row } from "../document.ts";

export const WORDS = {
  name: "Site manager",
  back: "Back",
  search: "Search",
  searchLabel: "Go to a page",
  searchNone: "No page matches.",
  searchUnread: (why: string): string => `Couldn't read the pages: ${why}`,
  searchSome: (shown: number, all: number): string => `Showing ${shown} of ${all}`,
  menu: "Menu",
  width: (now: string): string => `Width: ${now}`,
  outline: "The page",
  widthTip: (now: string, next: string): string => `Width: ${now} (click for ${next})`,
  close: "Close",
  seeSite: "See the site",
  backToPanel: "Back to the panel",
  rows: "What can change on this page",
  nothing: "Nothing on this page can be edited here.",
  loading: "Reading the page…",
  saving: "Saving…",
  saved: "Saved",
  unsaved: (n: number): string => (n === 1 ? "1 field not saved" : `${n} fields not saved`),
  failed: "Couldn't save",
  clash:
    "The file changed outside the Site manager. Your words are kept here; type again to save them over it.",
  unread: "Couldn't read this page",
  broke: (why: string): string => `The panel stopped on a problem: ${why}`,
  restart: "Start the panel again",
  title: "Title",
  /** A title past what a card's two lines hold. */
  longTitle: (n: number): string => `Long: ${n} characters, cards cut it short`,
  summary: "Summary",
  summaryHelp: "One line: under the title, in search results and link previews.",
  summaryNowhere: "The site doesn't show a summary on this kind of page.",
  noFields: "This part is edited in a later version of the panel.",
  checkFails: "Check fails",
  checks: "Checks on this part",
  refused: (problem: string): string =>
    `The site can't show this page as written (${problem}). Put it right here, and the page follows.`,
} as const;

/** A row's name, by what it is. */
export const KIND_WORDS: Readonly<Record<Row["kind"], string>> = {
  details: "Details",
  top: "Layout and cover",
  facts: "Facts",
  pictures: "Pictures",
  galleries: "Client galleries",
  section: "Section",
  text: "Text",
  note: "Note",
  media: "Pictures",
  place: "Place",
  cards: "Cards",
  gear: "Gear",
  cook: "Recipe",
};

/** How each way a page with pictures opens is named: its layout in Top. */
export const LAYOUT_WORDS: Readonly<Record<string, string>> = {
  behind: "Behind",
  side: "Beside",
  film: "Film",
  plain: "Plain",
};

/** A row's screen's heading: a section's title, as written; any other row's kind. */
export const rowHeading = (row: Row): string =>
  row.kind === "section" && row.text.trim() ? row.text : rowWords(row).name;

/** A place row drawn as a map, as the list and its screen name it. */
const MAP_ROW = "Map";

/** How a row reads in the page's list: its kind, then what it says or how many. */
export const rowWords = (row: Row): { name: string; detail: string } => {
  const name = row.map ? MAP_ROW : KIND_WORDS[row.kind];
  if (row.kind === "cook") return { name: row.text === "guide" ? "Guide" : name, detail: "" };
  if (row.kind === "top") {
    const covers = row.covers?.length ?? 0;
    const parts = [
      LAYOUT_WORDS[row.text] ?? "",
      covers === 1 ? "1 cover" : covers ? `${covers} covers` : "",
    ];
    return { name, detail: parts.filter(Boolean).join(" · ") };
  }
  if (row.count !== undefined) return { name, detail: row.count === 1 ? "1" : String(row.count) };
  return { name, detail: row.text };
};

/** The words of Checks, Changes, Publish, Needs you, History and Activity. */
export const LIVE_WORDS = {
  changes: "Changes",
  publish: "Publish",
  needs: "Needs you",
  history: "History",
  activity: "Activity",
  reading: "Reading…",
  unreadable: "Couldn't read it",
  none: "Nothing differs from what's live.",
  failing: (n: number): string => (n === 1 ? "1 check fails" : `${n} checks fail`),
  failingWait: "Publish waits until these pass.",
  held: "Held marks",
  code: "This copy's code isn't what's live",
  codeWait:
    "Publish sends content alone, onto the live site's code. Publish from a copy of main with only content changed.",
  codeMore: (n: number): string => `and ${n} more`,
  devOn: "Dev is on",
  devWait:
    "Publish goes to the live site and its pictures, which have no dev copy. Switch Dev off to publish.",
  clashes: "Changed on main too",
  clashesWait:
    "Main changed these since this copy last took it. Bring this copy up to date, then Publish.",
  behind: (n: number): string =>
    `Main has moved on by ${n} ${n === 1 ? "commit" : "commits"} since this copy took it.`,
  catchUp: "Bring this copy up to date",
  catchingUp: "Bringing this copy up to date…",
  caughtUp: "This copy is up to date with main.",
  onBranch: (branch: string): string =>
    `This copy is ${branch ? `on ${branch}, not main` : "on no branch"}, so it was left as it is. Switch to main to bring it up to date.`,
  ahead:
    "Main here has commits GitHub's main doesn't, so this copy was left as it is. Push them or open a pull request first.",
  differs:
    "These files differ here from main, so nothing was changed. Publish them or Undo them in Changes, then bring this copy up to date:",
  unmerged: (why: string): string => `It won't merge itself: ${why}. Merge it on GitHub.`,
  unnamed: (why: string): string =>
    `Its title and list of pages on GitHub couldn't be brought up to date: ${why}. It holds every page all the same.`,
  heldWarn: "These go live as they are. They don't stop Publish.",
  settings: "Site settings",
  undo: "Undo",
  undoOf: (what: string, where: string): string => `Undo ${what} on ${where}`,
  undoAll: "Undo all",
  chooseOf: (title: string): string => `Publish ${title}`,
  neededBy: (title: string): string => `${title} needs it. Unticking it keeps both here.`,
  goesWith: (title: string): string => `Goes with ${title}`,
  fillFirst: "Fill in first: a draft with facts to confirm isn't published",
  fillIn: "Fill in first",
  staying: "These stay here for a later Publish:",
  chooseAgain: "Choose in Changes",
  undoAllAsk:
    "Put every page back as it is live? Changes to pages on the site can't be undone here. New pages and files go to the trash.",
  deleteNew: "Delete this new page",
  deleteNewOf: (title: string): string => `Delete ${title}, a new page`,
  deleteAsk: (title: string): string =>
    `Delete ${title}? Its files go to the trash, and Activity can put it back.`,
  deleting: "Deleting…",
  deleted: (title: string): string => `${title} is in the trash. Activity can put it back.`,
  putBack: "Put back",
  putBackOf: (title: string): string => `Put back ${title}`,
  takeBack: "Take back",
  takeBackOf: (title: string): string => `Take back ${title}`,
  takeBackAsk: (n: number, title: string): string =>
    `Take back #${n}, ${title}? A pull request puts these back as they were, for you to merge:`,
  takeBackFile: (file: string, added: boolean): string =>
    added ? `${file}: taken out` : `${file}: put back`,
  takeBackGo: "Open the pull request",
  keepLive: "Keep it live",
  takenBack: (n: number): string => `Pull request #${n}`,
  keep: "Keep my changes",
  undoing: "Putting it back…",
  pageNew: "new page",
  pageGone: "taken off the site",
  footReading: "reading",
  footChecking: "checking",
  footFailed: "checks failed",
  footMerging: "merged, deploying",
  footPr: (n: number, words: string): string => `pull request #${n} ${words}`,
  moved: "A file changed since it was read. Here it is as it is now.",
  added: "added",
  changed: "changed",
  removed: "removed",
  /** What Publish sends, said on its button: its pages, and the settings when they go. */
  goLive: (n: number, settings = false): string =>
    n === 0
      ? settings
        ? "Publish the site settings"
        : "Publish"
      : `Publish ${n === 1 ? "1 page" : `${n} pages`}${settings ? " and the site settings" : ""}`,
  pagesGo: "These go live:",
  staged: (n: number): string =>
    n === 1 ? "1 staged picture uploads first." : `${n} staged pictures upload first.`,
  steps:
    "Publish uploads the staged pictures, then opens a pull request of the content files alone, which merges itself once its checks pass.",
  originalsLooking: "Reading the edits waiting for the photos…",
  originalsUnread: (why: string): string =>
    `Couldn't read the edits waiting for the photos: ${why}`,
  // Counted by photo: an edit goes into a photo's own file, or into the file beside a RAW.
  originalsFirst: (edits: number, files: number, onSite: number): string =>
    `Publish first writes ${edits} ${edits === 1 ? "edit" : "edits"} for ${
      files === 1 ? "1 photo" : `${files} photos`
    }${onSite ? ` and ${onSite === 1 ? "1 picture" : `${onSite} pictures`} only the site has` : ""}. History can undo each write.`,
  originalsFiles: "Photos Publish writes edits for first",
  writingOriginals: "Writing the photos' edits…",
  originalsFailed: (names: readonly string[], site: readonly string[] = []): string => {
    const files = names.length
      ? `the edits for ${names.length === 1 ? "this photo" : "these photos"} couldn't be written: ${names.join(", ")}. ${names.length === 1 ? "Its edits are" : "Their edits are"} still waiting`
      : "";
    const onSite = site.length ? `the site couldn't take an edit: ${site.join("; ")}` : "";
    return `nothing was published, as ${[files, onSite].filter(Boolean).join(". Also, ")}`;
  },
  originalsOnly: (files: number): string =>
    `Edits written for ${files === 1 ? "1 photo" : `${files} photos`}. Nothing else differs from what's live.`,
  unlogged: (why: string): string => `History couldn't note this Publish: ${why}`,
  running: "Publishing…",
  failedRun: "Publish stopped",
  tryAgain: "Try again",
  opened: (n: number): string => `Pull request #${n} opened`,
  addedTo: (n: number): string => `Added to pull request #${n}`,
  lost: (pages: readonly string[]): string =>
    `Staged copies no record names now were dropped, from ${pages.join(", ")}.`,
  checking: (passed: number, running: number): string =>
    `Checks: ${passed} passed, ${running} still running`,
  checksFailed: (names: readonly string[]): string =>
    `These checks failed: ${names.join(", ")}. Fix it, then Publish again.`,
  merging: "Merged. Waiting for the deploy…",
  live: "Live",
  closed: "The pull request was closed without merging.",
  done: "Done",
  noNeeds: "Nothing needs you.",
  needKinds: {
    failed: "Check fails",
    held: "Held mark",
    draft: "Draft picture",
    page: "Draft",
    empty: "Empty",
    blocked: "Blocked",
    guess: "To check",
  },
  readingPictures: "Reading the pictures…",
  noHistory: "Nothing has happened to this page yet.",
  noActivity: "Nothing has happened yet.",
  happened: {
    save: "Saved",
    sync: "Synced",
    commit: "Committed",
    publish: "Published",
    "took back": "Taken back",
    sent: "Sent",
    made: "New page",
    linked: "Link made",
    deleted: "Deleted",
    edit: "Edited pictures",
  },
} as const;

/** How many pictures, in words. */
const pics = (n: number): string => `${n} ${n === 1 ? "picture" : "pictures"}`;

/** A key's path in the settings, in words: `labels.media.what` is Labels › Media › What. */
const pathWords = (path: readonly string[]): string =>
  path.map((k) => k.charAt(0).toUpperCase() + k.slice(1).replaceAll("-", " ")).join(" › ");

/** A tag as the site list keeps it, in words: `Animals|Penguins` is Animals › Penguins. */
const tagWords = (tag: string): string => tag.split("|").join(" › ");

/** Changes' words, by page and group. */
export const CHANGED_WORDS = {
  group: {
    pictures: "Pictures",
    page: "Page",
    files: "Photo files",
    settings: "Site settings",
  },
  count: (n: number): string => `${n} ${n === 1 ? "change" : "changes"}`,
  blocked: (why: string): string => `Held back: ${why}`,
  originals: (n: number): string =>
    `${n} ${n === 1 ? "edit" : "edits"} to write into the originals`,
  originalsHow: "Publish writes them into the photo files first",
  openPictures: "Open",
  openPicturesOf: (title: string): string => `Open the pictures of ${title}`,
  /** Some names, the first few and how many more. */
  names: (names: readonly string[]): string =>
    names.length <= 3
      ? names.join(", ")
      : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`,
  pictures: {
    added: (n: number): string => `${pics(n)} added`,
    removed: (n: number): string => `${pics(n)} taken off the page`,
  },
  aspect: {
    words: (n: number): string => `Words on ${pics(n)}`,
    place: (n: number): string => `Place set on ${pics(n)}`,
    time: (n: number): string => `Time changed on ${pics(n)}`,
    tags: (n: number): string => `Tags on ${pics(n)}`,
    gear: (n: number): string => `Camera or lens on ${pics(n)}`,
    credit: (n: number): string => `Credit on ${pics(n)}`,
    draft: (n: number): string => `Draft changed on ${pics(n)}`,
    copy: (n: number): string => `New web copies of ${pics(n)}`,
  },
  drafted: (n: number): string => `${pics(n)} kept as drafts`,
  undrafted: (n: number): string => `${pics(n)} out of drafts`,
  record: "Picture order or history",
  /** A list in the settings that gained or lost values: the site's tags by name. */
  list: (path: readonly string[], added: number, removed: number): string => {
    const tags = path[0] === "labels" && path[1] === "media";
    const thing = tags ? "tag" : "label";
    const where = tags ? "the site list" : pathWords(path.slice(1));
    if (added && !removed)
      return added === 1 ? `New ${thing} in ${where}` : `${added} new ${thing}s in ${where}`;
    if (removed && !added)
      return removed === 1
        ? `A ${thing} taken out of ${where}`
        : `${removed} ${thing}s taken out of ${where}`;
    return `${tags ? "Tags" : "Labels"} changed in ${where}`;
  },
  listValues: (path: readonly string[], added: readonly string[], removed: readonly string[]) => {
    const one = (v: string): string =>
      path[0] === "labels" && path[1] === "media"
        ? `${pathWords([path[2] ?? ""])} › ${tagWords(v)}`
        : v;
    return [...added.map(one), ...removed.map((v) => `${one(v)} (taken out)`)].join(", ");
  },
  setting: (path: readonly string[]): string => `${pathWords(path)} changed`,
  /** A page's field: its name and its values as live has them and as they are here. */
  field: (name: string, how: "added" | "changed" | "removed"): string =>
    how === "added" ? `${name} set` : how === "removed" ? `${name} cleared` : `${name} changed`,
  cover: { added: "Cover chosen", changed: "Cover changed", removed: "Cover cleared" },
  /** Gear a page's groups gained or lost: `Gear added: RF100-500mm`. */
  gear: (added: readonly string[], removed: readonly string[]): string =>
    [
      ...(added.length ? [`Gear added: ${added.join(", ")}`] : []),
      ...(removed.length ? [`Gear taken out: ${removed.join(", ")}`] : []),
    ].join(" · "),
  layout: "Layout changed",
  sections: (r: { added: number; changed: number; removed: number }): string =>
    [
      r.added ? `${r.added} added` : "",
      r.changed ? `${r.changed} changed` : "",
      r.removed ? `${r.removed} removed` : "",
    ]
      .filter(Boolean)
      .join(", "),
  /** A value as it was and as it is now. */
  moved: (was: string | undefined, now: string | undefined): string =>
    was !== undefined && now !== undefined
      ? `${was} → ${now}`
      : now !== undefined
        ? now
        : was !== undefined
          ? `was ${was}`
          : "",
  /** A file of a page that isn't its page.yaml or record, by what it holds. */
  file: (name: string, how: "added" | "changed" | "removed"): string => {
    const what =
      name === "recipe.cook"
        ? "Recipe steps"
        : name === "guide.cook"
          ? "Build steps"
          : name.endsWith(".md")
            ? "Page words"
            : `The file ${name}`;
    return how === "added"
      ? `${what} added`
      : how === "removed"
        ? `${what} taken out`
        : `${what} changed`;
  },
  newPage: "A new page",
  gonePage: "The page taken off the site",
} as const;

/** Needs you's words for what the pictures need. */
export const NEEDED_WORDS = {
  blocked: (n: number, why: string): string => `${n} ${n === 1 ? "picture" : "pictures"} · ${why}`,
  blockedWhy: "Blocked",
  guesses: (n: number): string => `${n} best ${n === 1 ? "guess" : "guesses"} to check`,
} as const;

/** The Pictures row's words. */
export const PICTURE_WORDS = {
  pictures: "Pictures",
  notKept: (why: string): string => `Edits not kept on this Mac: ${why}`,
  reading: "Reading the pictures…",
  unread: (why: string): string => `The pictures can't be read: ${why}`,
  none: "No pictures yet. Add pictures attaches a folder of yours.",
  noneShown: "None shown. Show all to see every picture.",
  show: "Show",
  filter: {
    all: "All",
    alt: "No words",
    draft: "Drafts",
    waiting: "Waiting for Stage",
    off: "Off the page",
  },
  mark: { new: "New", changed: "Changed", leaving: "Leaving" },
  off: "Off the page",
  draft: "Draft",
  noAlt: "No words",
  here: "On this machine only",
  cover: "Cover",
  picked: (n: number): string => `${n} picked`,
  tagAll: "Add a tag to all",
  apply: "Apply",
  folders: "Folders attached",
  noFolders: "No folder is attached yet.",
  detach: "Detach",
  detachOf: (path: string): string => `Detach ${path}`,
  attached: "Folder attached. Its pictures join the page.",
  detached: (path: string): string => `${path} detached. Its pictures leave the page.`,
  detachAsk: (path: string): string =>
    `Detach ${path}? Its pictures leave the page; the files stay where they are.`,
  keepFolder: "Keep it",
  undoDetach: (path: string): string => `Attach ${path} again`,
  reattached: (path: string): string => `${path} attached again.`,
  pickFolder: "Pick a folder",
  filmOf: (name: string): string => `${name}, played from its file`,
  oldWaits:
    "The folder settings in .env haven't moved yet, so no folder can be attached or detached. They wait for these folders:",
  oldMissing: "Folders not plugged in",
  oldHow: "Plug them in and start the Site manager again to move the settings whole.",
  oldSure:
    "Moving without them leaves those folders' settings behind: attach them again once they are back.",
  moveWithout: "Move without them",
  keepWaiting: "Keep waiting",
  movedOld: (dropped: number, report: string): string =>
    `Moved the folder settings from .env.${dropped ? ` ${dropped} not kept whole.` : ""} The full report is in ${report}.`,
  stage: "Stage",
  looking: "Looking at what Stage would do…",
  leftOut: (n: number): string =>
    `${n} ${n === 1 ? "picture stays" : "pictures stay"} off: ${n === 1 ? "it isn't" : "they aren't"} ticked.`,
  staged: "Staged. Publish uploads the copies.",
  send: "Send",
  sendSays: (c: { add: number; change: number; off: number }): string =>
    c.add + c.change + c.off === 0
      ? "Nothing new to send."
      : [
          c.add ? `${c.add} to add` : "",
          c.change ? `${c.change} to change` : "",
          c.off ? `${c.off} to take off` : "",
        ]
          .filter(Boolean)
          .join(", ") + ".",
  /** A gallery's photos ticked to go, said when some or all stay off. */
  sendTicked: (t: { readonly ticked: number; readonly of: number }): string =>
    t.ticked === 0
      ? t.of === 1
        ? "Its photo isn't ticked. Tick it in Choose to send it."
        : `None of its ${t.of} photos is ticked. Tick the ones to send in Choose.`
      : `${t.ticked} of its ${t.of} photos ${t.ticked === 1 ? "is" : "are"} ticked to go.`,
  sendThen:
    "The photos go to the gallery now, and the client sees them on their link at once. Publish has nothing to do with it.",
  sendNow: "Send now",
  sent: "Sent. The client sees it on their link now.",
  sending: "Sending…",
  heldOut: (n: number): string =>
    `${n} ${n === 1 ? "picture is" : "pictures are"} left out of this Stage:`,
  asDrafts: "Stage them anyway, as drafts the site doesn't show until they have words",
  besides: "Stage also changes:",
  replacing: "These files' own words replace what the site has:",
  replaced: (name: string, field: string, site: string, file: string): string =>
    file
      ? `${name}: its ${field} "${site}" becomes "${file}"`
      : `${name}: its ${field} "${site}" is taken off`,
  wordField: {
    title: "title",
    headline: "short title",
    caption: "caption",
    alt: "alt text",
  } as Readonly<Record<string, string>>,
  newTags: (tags: readonly string[]): string =>
    `New tags join the site's labels: ${tags.join(", ")}`,
  pageFacts: (facts: readonly string[]): string => `This page's facts: ${facts.join(", ")}`,
  saveEdits: "Save edits",
  heldEdit: (title: string): string => `${title}: waiting for Save edits.`,
  discard: "Discard edits",
  discarded: "Edits discarded. The photo files are as they were.",
  waitAway: (n: number): string =>
    `${n} ${n === 1 ? "edit" : "edits"} made on the site ${n === 1 ? "waits" : "wait"} for ${n === 1 ? "its picture's" : "their pictures'"} folder: Publish offers ${n === 1 ? "it" : "them"} once the folder is attached and plugged in.`,
  editsOf: (n: number): string => `${n} edits to pictures`,
  saveSays: (files: number): string =>
    `These go into ${files} photo ${files === 1 ? "file" : "files"}:`,
  saveThen: "They're written into your original files.",
  writeN: (files: number): string => `Write into ${files} ${files === 1 ? "file" : "files"}`,
  saving: "Writing…",
  savedSays: (files: number): string =>
    `Written into ${files} photo ${files === 1 ? "file" : "files"}.`,
  nothing: "nothing",
  conflictsHead: "These stay as they are, since the edits set them back and forth:",
  conflictOf: (field: string, name: string, values: readonly string[]): string =>
    name ? `${field} of ${name}: ${values.join(", ")}` : values.join(", "),
  failedHead: (failed: number, written: number): string =>
    `${failed} ${failed === 1 ? "file" : "files"} couldn't be written${written ? `; the other ${written} ${written === 1 ? "was" : "were"}` : ""}. The edits to ${failed === 1 ? "it" : "them"} still wait for Publish:`,
  failedOf: (name: string, error: string): string => `${name}: ${error}`,
  siteFailedHead: (n: number): string =>
    `The site has the edits, but ${n} web ${n === 1 ? "copy keeps" : "copies keep"} the old facts until the next Publish:`,
  saveNothing: "These edits change nothing: the files already say the same.",
  saveClear: "Clear these edits",
  saveCleared: "Edits that changed nothing cleared.",
  saveOnSite: (n: number): string =>
    `On the site, for ${n} ${n === 1 ? "picture" : "pictures"} with no folder here:`,
  saveOnSiteThen: (gallery: boolean): string =>
    gallery
      ? "The client sees them on their link at once. They go into the photos' own files once their folders are attached."
      : "The preview shows them at once, and they go out with Publish. They go into the pictures' own files once their folders are attached.",
  writeBoth: (files: number, site: number): string =>
    `${files ? `Write into ${files} ${files === 1 ? "file" : "files"} and` : "Write"} on the site for ${site}`,
  savedBoth: (files: number, site: number): string =>
    `${files ? `Written into ${files} photo ${files === 1 ? "file" : "files"}, and` : "Written"} on the site for ${site} ${site === 1 ? "picture" : "pictures"}.`,
  /** Back to the grid, where no panel Back steps there (a client gallery's screen). */
  back: "Back to pictures",
  alt: "Alt text",
  caption: "Caption",
  tags: "Tags",
  group: { who: "Who", what: "What", scene: "Scene" },
  add: "Add",
  remove: "Remove",
  removeTag: (tag: string): string => `Remove tag ${tag}`,
  tagAdded: (tag: string): string => `Tag ${tag} added`,
  tagRemoved: (tag: string): string => `Tag ${tag} removed`,
  place: "Place",
  noPlace: "No place.",
  map: "Open on a map",
  setCover: "Set as cover",
  makeCover: "Make it the only cover",
  unCover: "Take off as cover",
  putBack: "Put back on the page",
  offline: (folders: readonly string[]): string =>
    `Not here now: ${folders.join(", ")}. Plug the drive in to see its pictures.`,
} as const;

/** The Client galleries row's words. */
export const CLIENT_WORDS = {
  layout: "Page",
  layoutOf: (title: string): string => `Page of ${title}`,
  layoutHelp:
    "How the gallery's page lays out its photos, in gallery.yaml. The client sees a change after the next Send.",
  attachLayout: "Attach its folder (Photos, then Add pictures) to lay out its page.",
  convertHead: "Convert this page",
  convertLong:
    "This gallery.yaml lays its page out the old way. Convert writes it in the form every page uses, so it can be edited here.",
  waitingSays: (n: number): string =>
    `${n} ${n === 1 ? "edit" : "edits"} to this page, made in the old media window, ${n === 1 ? "waits" : "wait"} beside the settings. Convert makes ${n === 1 ? "it" : "them"} and writes the page.`,
  waiting: "Edits waiting",
  skipped: "Edits that no longer fit",
  convertSays: (backups: readonly string[]): string =>
    `Convert first keeps a copy of each file as it is: ${backups.join(" and ")}. Then it writes the new form, and keeps it only if it lays out the very same page.`,
  asConverted: "The page as Convert leaves it:",
  convert: "Convert",
  cantConvert: (why: string): string =>
    `This page can't be converted, so nothing is written: ${why}`,
  converted: "Converted. The page can be edited here now.",
  kept: (files: readonly string[]): string =>
    `Copies of the files as they were before Convert: ${files.join(", ")}.`,
  discard: "Discard the waiting edits",
  discardSays: (n: number, backup: string): string =>
    `Discard ${n === 1 ? "this edit" : `these ${n} edits`}? A copy of the file they wait in is kept at ${backup}. The page stays as gallery.yaml has it.`,
  discarded: "Discarded. Their copy is kept beside the settings.",
  noRows: "No rows yet: the page shows its photos by when they were taken.",
  backToPage: "Back to the page",
  saving: "Writing…",
  written: "Written to gallery.yaml.",
  layoutMoved: "gallery.yaml changed outside the Site manager. Here it is as it is now.",
  unmatchedUnread: (why: string): string =>
    `The photos can't be read to check each section has one now (${why}). Send checks them itself.`,
  unmatchedHead: "Send stops until a photo matches each of these:",
  unmatched: (section: string, group: string, value: string): string =>
    group === "places"
      ? `${section}: no photo was taken in ${value} yet.`
      : group === "camera"
        ? `${section}: a client gallery's photos name no camera, so “${value}” matches none. Take it out of gallery.yaml.`
        : `${section}: no photo has the ${group} tag “${value}” yet. Tag the photos for it in Photos (a picture's Tags).`,
  galleries: "Client galleries",
  opening: "Opening the client galleries…",
  pageNote: "Client galleries are made and sent in the Site manager.",
  pageOpen: "Open client galleries",
  reading: "Reading…",
  unread: (why: string): string => `The client galleries can't be read: ${why}`,
  none: "No client galleries yet. New gallery makes one from a folder of photos.",
  newGallery: "New gallery",
  deleted: (title: string): string => `${title} is deleted: its photos stay in their folder.`,
  back: "Back to galleries",
  backTo: (title: string): string => `Back to ${title}`,
  gone: "That gallery isn't here any more.",
  galleryOf: (title: string): string => `Client gallery ${title}`,
  photosOf: (title: string): string => `Photos of ${title}`,
  notSent: "Nothing sent yet",
  photosSent: (n: number): string => (n === 1 ? "1 photo" : `${n} photos`),
  folders: (n: number): string =>
    n === 0 ? "No folder attached" : n === 1 ? "1 folder" : `${n} folders`,
  show: "Show on the site",
  showHelp:
    "Shows it on this site's client page exactly as a client sees it, through a link that works only while the Site manager runs.",
  showDraft:
    "Shows it on the preview as its first Send would, made from its folder. Nothing reaches a client until you Send.",
  photos: "Photos",
  details: "Details",
  title: "Title",
  place: "Place",
  date: "Date",
  detailsHelp:
    "Kept in the folder's gallery.yaml, never in the repo. The client sees a change after the next Send.",
  detailsWritten: "Written to gallery.yaml. Send carries it to the client.",
  detailsMoved: "gallery.yaml changed outside the Site manager. Here it is as it is now.",
  attachFirst: "Attach its folder (Photos, then Add pictures) to change its details.",
  unplugged: (folder: string): string => `${folder} isn't plugged in.`,
  unreadable: (why: string): string => `gallery.yaml can't be read: ${why}`,
  links: "Links",
  noLinks: "No links yet.",
  state: {
    live: "Live",
    expired: "Expired",
    revoked: "Revoked",
    unknown: "Couldn't check if revoked",
  },
  made: (day: string): string => `made ${day}`,
  ends: (day: string, gone: boolean): string => `${gone ? "ended" : "ends"} ${day}`,
  endless: "no end",
  downloads: "downloads",
  viewOnly: "view only",
  sharing: (one: boolean, sets: boolean): string =>
    one && sets
      ? "shares photos and collections"
      : one
        ? "shares single photos"
        : sets
          ? "shares collections"
          : "no sharing",
  opened: (day: string | undefined): string => (day ? `last opened ${day}` : "never opened"),
  shares: (n: number): string => (n === 1 ? "1 share" : `${n} shares`),
  copy: "Copy",
  copyOf: (name: string): string => `Copy the link “${name}”`,
  showAs: "Show as this link's client sees it",
  showAsOf: (name: string): string => `Show as the link “${name}” sees it`,
  copied: "Copied.",
  copyFailed: "Couldn't copy: the browser refused.",
  revoke: "Revoke",
  revokeOf: (name: string): string => `Revoke the link “${name}”`,
  revokeSays: (name: string): string =>
    `Revoke the link “${name}”? It and every share it made stop working within a minute, for good.`,
  revokeIt: "Revoke it",
  revoked: "Revoked.",
  onDev: "(On the preview.)",
  newLink: "New link",
  addLink: "Add a link",
  cancel: "Cancel",
  allowDownloads: "Let the client download the originals",
  allowShareOne: "Let the client share single photos",
  allowShareSets: "Let the client make collections to share",
  days: "Days it works",
  noEnd: "No end",
  note: "Note",
  noteHelp: "Who it's for",
  lookFirst: "Look first",
  newSays: (
    may: { readonly download: boolean; readonly shareOne: boolean; readonly shareSets: boolean },
    days: number | undefined,
  ): string => {
    const lets = [
      may.download ? "download the originals" : "",
      may.shareOne ? "share single photos" : "",
      may.shareSets ? "make collections to share" : "",
    ].filter(Boolean);
    const said = lets.length
      ? `lets the client ${lets.length > 1 ? `${lets.slice(0, -1).join(", ")} and ${lets.at(-1)}` : lets[0]}`
      : "shows the photos only";
    return `A link that ${said}${days ? `, for ${days} ${days === 1 ? "day" : "days"}` : ", with no end"}.`;
  },
  makeLink: "Make the link",
  linkMade: "Link made.",
  newLinkIs: "The new link:",
  copyNew: "Copy the new link",
  keep: "Keep it",
  delete: "Delete",
  deleteGallery: "Delete gallery",
  deleteSays: (d: {
    hosted: number;
    links: readonly string[];
    folders: readonly string[];
  }): string =>
    [
      d.hosted
        ? `Deletes its ${d.hosted === 1 ? "file" : `${d.hosted} files`} from the client site at once${d.links.length ? ` and revokes ${d.links.length === 1 ? "its link" : `its ${d.links.length} links`}` : ""}.`
        : "Forgets it here: none of it is on the client site.",
      d.folders.length ? "Its folders and their photos stay on this machine." : "",
      "This can't be undone.",
    ]
      .filter(Boolean)
      .join(" "),
  typeToDelete: (path: string): string => `Type ${path} to delete it`,
  shortName: "Short name",
  fromTitle: "From the title",
  shortNameHelp:
    "Its address on the client site. It can't change once made: a new name is a new gallery.",
  pickFolder: "Pick a folder",
  newGallerySays: (
    path: string,
    folders: readonly string[],
    titled?: string,
    found?: number,
  ): string =>
    `Makes ${path} from ${folders.join(", ")}${found === undefined ? "" : `, where it found ${found === 1 ? "1 photo or film" : `${found} photos and films`}`}.${titled ? ` Its title goes in ${titled}.` : ""} No photo is ticked yet: tick the ones to send in Photos. Nothing reaches the client site until Send.`,
  folder: "Folder",
  folderHelp: "Pick it, or paste its path",
  makeIt: "Make it",
} as const;

/** Places and times, a page's pictures on a map and in a table, and the location history. */
export const PLACE_WORDS = {
  map: "Map of the pictures with a place",
  mapHelp: "Click a pin to select its picture, or a cluster for its pictures.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  noMap: "The map can't be drawn here (this browser has no WebGL).",
  noPlace: "No place",
  noTime: "No time",
  keepMoment: "keeping the moment",
  keepClock: "keeping the clock reading",
  placeSet: (town: string, n: number): string =>
    `Place ${town}: ${n} ${n === 1 ? "picture" : "pictures"}`,
  shifted: (by: string): string => `Time ${by}`,
  zoned: (zone: string, keep: string): string => `Zone ${zone}, ${keep}`,
  filled: (name: string, why: string): string => `Place for ${name} (${why})`,
  clocked: (by: string, zone?: string): string => `Clock ${by}${zone ? ` · ${zone}` : ""}`,
} as const;

/** The Time and place view, and its Shift time and Set place actions. */
export const TIME_WORDS = {
  view: "Time and place",
  pictures: (n: number): string => `${n} ${n === 1 ? "picture" : "pictures"}`,
  // Shift time
  shift: "Shift time",
  shiftBy: "Shift by",
  shiftHint: "+1h, -30m, +1d",
  byShift: "Shift",
  byZone: "Zone",
  zoneTo: "Time zone",
  zoneHint: "-03:00 or America/Argentina/Ushuaia",
  keepMoment: "Keep the moment",
  keepMomentTip: "The moment stays; the clock reading moves to the new zone.",
  keepClock: "Keep the clock",
  keepClockTip: "The clock reading stays; the moment moves.",
  zoneFromPlace: "Zone from each picture's place",
  noTimes: "None of these have a time to shift.",
  badShift: "Write it like +2h59m",
  badZone: "Write an offset such as -03:00 or a zone such as Europe/Paris.",
  nothing: "Nothing changes.",
  more: (n: number): string => `+${n} more`,
  apply: (n: number): string => (n ? `Shift ${n}` : "Shift"),
  cancel: "Cancel",
  shifted: (n: number): string => `Time shifted for ${n} ${n === 1 ? "picture" : "pictures"}`,
  // Set place
  setPlace: "Set place",
  siteTown: "Pictures on the site only keep the town, not the exact spot.",
  // Clocks far off
  oddCount: (n: number): string => `${n} odd ${n === 1 ? "time" : "times"}`,
  oddTip: "Before 1990, in the future, or over a year from the rest. Select them to fix the clock.",
  // A day's actions
  dayActions: (day: string): string => `${day}: shift or place`,
  shiftDay: (n: number): string => `Shift the day (${n})`,
  shiftCamera: (camera: string, n: number): string => `Shift ${camera} (${n})`,
  placeDay: (n: number): string => `Set place for the day (${n})`,
  // The map's groups
  here: (n: number): string => `${n} ${n === 1 ? "picture" : "pictures"} here`,
  selectThese: "Select these",
  setPlaceHere: "Set place here",
  setPlaceHereTip: "Puts the selected pictures here.",
  closeGroup: "Close",
  far: "Far from the rest:",
  // The view
  location: "Location",
  locationTip: "Where your location history puts you each hour.",
  noHistory: "No location history for these days. Add one in Settings, Location history.",
  noCamera: "Unknown camera",
  zoneNone: "no zone",
  camerasSwitch: "Cameras",
  map: "Map",
  noPlaceCount: (n: number): string => `${n} without a place`,
  clockOff: (ms: number, zone?: string): string => {
    const minutes = Math.round(Math.abs(ms) / 60_000);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const size = [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
    return `Clock looks ${size} ${ms > 0 ? "behind" : "ahead"}${zone ? ` · ${zone}` : ""}`;
  },
  clockWhyTrack: (n: number): string =>
    `Its GPS meets your track at ${n} ${n === 1 ? "picture" : "pictures"} only once moved`,
  clockAgrees: "Clock agrees",
  clockRef: "Others read against it",
  clockUnknown: "Nothing to compare",
  clockNoZone: "No zone · nothing to compare",
  clockWhy: (n: number, other: string): string =>
    `Reads off against the ${other} at ${n} shared ${n === 1 ? "moment" : "moments"}:`,
  applyClock: "Apply",
  applyClockTip: (n: number): string =>
    `Shift all ${n} of this camera's pictures. To shift only some, select them and use Shift time.`,
  dismiss: "Not now",
  noTime: "No time",
  noTimeTip: "No capture time, so not in the rows. Select them to set one.",
  hour: (h: string): string => `${h}:00`,
  select: (name: string): string => `Select ${name}`,
  empty: "No pictures with a time match the filter.",
  selectWithout: "Select the pictures with no place",
  zoneOfRows: "The rows' time zone",
  history: "history",
  fromPictures: "from the pictures",
  clockApplied: (camera: string, n: number): string =>
    `${camera} clock shifted for ${n} ${n === 1 ? "picture" : "pictures"}`,
  clockOffShort: "Clock looks off",
  noTimeCount: (n: number): string => `${n} without a time`,
  summary: (pictures: number, cameras: number): string =>
    `${pictures} ${pictures === 1 ? "picture" : "pictures"} · ${cameras} ${cameras === 1 ? "camera" : "cameras"}`,
  clockOffTip: "A tinted column is a camera whose clock disagrees with the others.",
} as const;

/** Settings' Location history: the Timeline exports and GPX files places and times read. */
export const HISTORY_WORDS = {
  name: "Location history",
  says: "A Google Maps Timeline export or a GPX file. It suggests places and time zones for pictures without GPS, and draws your path on the map. It stays on this machine.",
  reading: "Reading the files…",
  none: "No files yet.",
  files: "Location history files",
  unread: (why: string): string => `Can't be read: ${why}`,
  covers: (from: string, to: string, points: number): string =>
    `${from === to ? from : `${from} to ${to}`} · ${points.toLocaleString("en-US")} ${points === 1 ? "point" : "points"}`,
  replace: "Replace…",
  replaceOf: (name: string): string => `Replace ${name}`,
  remove: "Remove",
  removeOf: (name: string): string => `Remove ${name}`,
  choose: "Choose a file…",
  another: "Add another file…",
  path: "File path",
  pathHelp: "Paste the file's full path.",
  add: "Add file",
} as const;

/** Counted words: "1 file", "2 files". */
const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

/** Settings' Writes go to and Storage, the media hosts' upkeep. */
export const UPKEEP_WORDS = {
  writesName: "Writes go to",
  production: "Production",
  dev: "Dev",
  writesHelp: "Dev sends Sync and site edits to the preview, to try them out.",
  storageName: "Storage",
  storageSays:
    "The site's file storage, for every album at once. Each looks first and changes nothing until you confirm.",
  productionOnly: "Production only. Switch to Production to use these.",
  look: "Look",
  keep: "Keep them",
  close: "Close",
  check: "Verify uploads",
  checkHelp: "Checks every album's files are in storage, and lists missing and leftover files.",
  checked: (items: number, host: string, missing: number, strays: number): string =>
    `Checked ${many(items, "item")} on ${host}: ${many(missing, "file")} missing, ${many(strays, "leftover file")}.`,
  missing: "Missing",
  strays: "Leftover files",
  cantUndo: "Deleting removes them from the site's storage. It can't be undone.",
  deleteStrays: (n: number): string => `Delete ${many(n, "leftover file")}`,
  straysDeleted: "Leftover files deleted.",
  clean: "Delete old copies",
  cleanHelp: "Deletes old picture copies the live site hasn't used in 30 days.",
  old: (n: number): string =>
    n
      ? `${many(n, "old copy", "old copies")} unused for 30 days. Deleting can't be undone.`
      : "No old copies to delete.",
  deleteOld: (n: number): string => `Delete ${many(n, "copy", "copies")}`,
  oldDeleted: "Old copies deleted.",
  fill: "Repair site data",
  fillHelp: "Rebuilds missing previews, map pins and licenses in every album's site record.",
  toAdd: "To add",
  writesRecords: "Writes to the site records.",
  nothingToRepair: "Nothing to repair.",
  repair: (n: number): string => `Repair ${many(n, "item")}`,
  repaired: "Site data fixed.",
} as const;

/** Settings' Faces and Tags, over every attached folder. */
export const LIBRARY_WORDS = {
  facesName: "Faces",
  tagsName: "Tags",
  faces: "Faces",
  facesSays:
    "Every name Lightroom's face regions give in your attached folders. Tag every picture a face is in, then check each one before it's written.",
  loadingFaces: "Loading faces…",
  noFaces: "Lightroom names no faces here.",
  toTag: (n: number): string => `${many(n, "picture")} to tag`,
  allTagged: "all tagged",
  tagFace: (name: string): string => `Tag ${name}`,
  group: "Group",
  tagAs: "Tag as",
  needsRelease: "A public picture that names someone under Who needs a model release.",
  lookAt: (n: number): string => `Look at ${many(n, "picture")}`,
  everyHasIt: "Every picture has it",
  pickPictures: "Pictures to tag",
  tagsSays:
    "The tags in your attached folders, with how many pictures carry each. Rename, merge or retire one across every picture and the site's records.",
  loadingTags: "Loading tags…",
  noneYet: "None yet.",
  count: (n: number): string => many(n, "picture"),
  keywords: "Plain keywords",
  fileUnder: (keyword: string, group: string): string => `File ${keyword} under ${group}`,
  change: (n: number): string => `Change ${many(n, "tag")}`,
  newName: "New name",
  mergeInto: "Merge into",
  rename: "Rename",
  merge: "Merge",
  retire: "Retire",
  records: (files: number, items: number): string =>
    `Also changes ${many(files, "picture")} in ${many(items, "page")}'s site records.`,
  writeRecords: "Write into the site records",
  keepAsIs: "Leave as is",
  written: (files: number, records: number): string =>
    `Written into ${many(files, "file")}${records ? ", and the site records" : ""}.`,
  writtenBut: (files: number, failed: number): string =>
    `Written into ${many(files, "file")}. ${many(failed, "file")} couldn't be written.`,
  people: "People and releases",
  released: (released: number, pictures: number): string =>
    `${released} of ${many(pictures, "picture")} released`,
  blocked: (who: string): string => `Can't go public, no release: ${who}`,
  noPeople: "No one is tagged yet.",
} as const;

/**
 * Where the site shows a page's summary, by its kind, where that isn't under the title, in search
 * results and link previews. `null`: the site shows it nowhere, so the panel offers no Summary.
 */
export const SUMMARY_SHOWN: Readonly<Record<string, string | null>> = {
  experience: null,
  research: null,
  talk: null,
  recipe: null,
  software: "One line, on its card on Software.",
  project:
    "One line: under the title, on its card on Projects, in search results and link previews.",
  album: "One line, under the title.",
  external: "One line, on its card on the Blog and in the Blog's feeds.",
  post: "One line: on its card on the Blog, in the Blog's feeds, in search results and link previews.",
  experiment: "One line, in search results and link previews.",
  home: "One line, under the title.",
  "not found": "One line, under the title.",
  "link expired": "One line, under the title.",
};

/** The running jobs at the panel's foot. */
export const JOB_WORDS = {
  running: "Running now",
  working: "Working",
  of: (done: number, total: number): string =>
    `${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`,
  progressOf: (title: string): string => `How far ${title} has got`,
  stop: "Stop",
  stopOf: (title: string): string => `Stop ${title}`,
} as const;

/** Undo of a picture edit, in History. */
export const UNDO_WORDS = {
  undo: "Undo",
  undoOf: (title: string): string => `Undo ${title}`,
  looking: "Looking…",
  says: (n: number): string =>
    n === 0
      ? "Nothing to put back: each field has changed since, or holds the value already."
      : `Puts back ${n} ${n === 1 ? "field" : "fields"}:`,
  refused: "This can't be undone now.",
  heldSince: (n: number): string =>
    `${n} ${n === 1 ? "field has" : "fields have"} changed since, so ${n === 1 ? "it stays" : "they stay"} as ${n === 1 ? "it is" : "they are"}.`,
  undoN: (n: number): string => `Undo ${n} ${n === 1 ? "field" : "fields"}`,
  writing: "Undoing…",
  keep: "Keep it",
  done: (title: string): string => `Undone: ${title}.`,
  undone: "Undone",
  cant: "Can't be undone here",
} as const;

/** Include: which files of a page's folders go on it. */

/** A picture's facts as Save edits and Undo name them. */
export const FACT_WORDS: Readonly<Record<string, string>> = {
  taken: "Time taken",
  zone: "Time zone",
  lat: "Latitude",
  lon: "Longitude",
  town: "Town",
  state: "State",
  country: "Country",
  countryCode: "Country code",
  title: "Title",
  headline: "Headline",
  caption: "Caption",
  alt: "Alt text",
  creator: "Creator",
  credit: "Credit",
  copyright: "Copyright",
  release: "Model release",
  who: "Who",
  what: "What",
  scene: "Scene",
  keywords: "Keywords",
  rating: "Stars",
  label: "Color label",
};

/** A fact in words, or its own name for one with none. */
export const factWords = (field: string): string => FACT_WORDS[field] ?? field;
