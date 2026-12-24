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
  menu: "Menu",
  width: (now: string): string => `Width: ${now}`,
  outline: "The page",
  widthTip: (now: string, next: string): string => `Width: ${now} (click for ${next})`,
  close: "Close",
  rows: "What can change on this page",
  nothing: "Nothing on this page can be edited here.",
  loading: "Reading the page…",
  saving: "Saving…",
  saved: "Saved",
  failed: "Couldn't save",
  clash:
    "The file changed outside the Site manager. Your words are kept here; type again to save them over it.",
  unread: "Couldn't read this page",
  broke: (why: string): string => `The panel stopped on a problem: ${why}`,
  restart: "Start the panel again",
  title: "Title",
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

/** How a row reads in the page's list: its kind, then what it says or how many. */
export const rowWords = (row: Row): { name: string; detail: string } => {
  const name = KIND_WORDS[row.kind];
  if (row.kind === "cook") return { name: row.text === "guide" ? "Guide" : name, detail: "" };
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
  heldWarn: "These go live as they are. They don't stop Publish.",
  settings: "Settings",
  undo: "Undo",
  undoOf: (what: string, where: string): string => `Undo ${what} on ${where}`,
  undoAll: "Undo all",
  undoAllAsk: "Put every page back as it is live? This can't be undone here.",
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
  rowsMoved: (r: { added: number; changed: number; removed: number }): string =>
    [
      r.added ? `${r.added} added` : "",
      r.changed ? `${r.changed} changed` : "",
      r.removed ? `${r.removed} removed` : "",
    ]
      .filter(Boolean)
      .join(", "),
  goLive: (n: number): string => (n === 1 ? "Publish 1 page" : `Publish ${n} pages`),
  goLiveSettings: "Publish",
  pagesGo: "These go live:",
  staged: (n: number): string =>
    n === 1 ? "1 staged picture uploads first." : `${n} staged pictures upload first.`,
  steps:
    "Publish uploads the staged pictures, then opens a pull request of the content files alone, which merges itself once its checks pass.",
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
  needKinds: { failed: "Check fails", held: "Held mark", draft: "Draft picture" },
  noHistory: "Nothing has happened to this page yet.",
  noActivity: "Nothing has happened yet.",
  happened: {
    save: "Saved",
    sync: "Synced",
    commit: "Committed",
    publish: "Published",
    edit: "Edited pictures",
  },
} as const;

/** Changes' words, by page and part. */
export const CHANGED_WORDS = {
  part: {
    top: "Top",
    body: "Body",
    pictures: "Pictures",
    settings: "Page settings",
    files: "Files",
  },
  count: (n: number): string => `${n} ${n === 1 ? "change" : "changes"}`,
  blocked: (why: string): string => `Held back: ${why}`,
  originals: (n: number): string =>
    `${n} ${n === 1 ? "edit" : "edits"} to write into the originals`,
  originalsHow: "Publish writes them into the photo files first",
} as const;

/** The Pictures row's words. */
export const PICTURE_WORDS = {
  pictures: "Pictures",
  reading: "Reading the pictures…",
  unread: (why: string): string => `The pictures can't be read: ${why}`,
  none: "No pictures yet. Add pictures attaches a folder of yours.",
  noneShown: "None shown. Show all to see every picture.",
  show: "Show",
  filter: {
    all: "All",
    alt: "No alt text",
    draft: "Drafts",
    waiting: "Waiting for Stage",
    off: "Off the page",
  },
  mark: { new: "New", changed: "Changed", leaving: "Leaving" },
  off: "Off the page",
  draft: "Draft",
  noAlt: "No alt text",
  here: "On this machine only",
  cloudOnly: "Its folder isn't attached",
  cover: "Cover",
  pick: (name: string): string => `Pick ${name}`,
  picked: (n: number): string => `${n} picked`,
  altAll: "Alt text for all",
  tagAll: "Add a tag to all",
  apply: "Apply",
  unpick: "Unpick all",
  altAllDone: (n: number): string => `Alt text for ${n} pictures`,
  addPictures: "Add pictures",
  addHow:
    "The folders on this machine whose pictures join this page. Stage makes their web copies; Detach leaves the files where they are.",
  folders: "Folders attached",
  noFolders: "No folder is attached yet.",
  detach: "Detach",
  detachOf: (path: string): string => `Detach ${path}`,
  attached: "Folder attached. Stage makes its pictures' web copies.",
  detached: (path: string): string => `${path} detached. Its pictures leave at the next Stage.`,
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
  inside: "Settings",
  insideFor: (path: string): string => `Settings for ${path}`,
  insideOf: (path: string): string => `The folders inside ${path}`,
  readingInside: "Reading the folders inside…",
  unplugged: "Its drive isn't plugged in, so the folders inside can't be shown.",
  takeInside: "Take the folders inside it too",
  noInside: "It has no folders inside.",
  insideLine: (name: string, files: number): string =>
    `${name} · ${files.toLocaleString("en-US")} ${files === 1 ? "file" : "files"}`,
  goesBy: (name: string, albums: readonly string[]): string =>
    `${name} is attached by itself, to ${albums.join(", ")}`,
  insideSaved: "Saved. The next Stage takes the folders as ticked.",
  stage: "Stage",
  stageN: (n: number): string => `Stage ${n}`,
  looking: "Looking at what Stage would do…",
  stageSays: (c: { add: number; change: number; off: number }): string =>
    c.add + c.change + c.off === 0
      ? "Nothing new to stage."
      : [
          c.add ? `${c.add} to add` : "",
          c.change ? `${c.change} to change` : "",
          c.off ? `${c.off} to take off` : "",
        ]
          .filter(Boolean)
          .join(", ") + ".",
  leftOut: (n: number, rule: string): string =>
    `${n} ${n === 1 ? "picture stays" : "pictures stay"} off: the page takes ${rule}.`,
  stageThen: "The copies are made on this machine. Publish uploads them.",
  stageNow: "Stage now",
  staging: "Staging…",
  staged: "Staged. Publish uploads the copies.",
  send: "Send",
  sendN: (n: number): string => `Send ${n}`,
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
  sendThen:
    "The photos go to the gallery now, and the client sees them on their link at once. Publish has nothing to do with it.",
  sendNow: "Send now",
  waitingSend: "Waiting to send",
  sent: "Sent. The client sees it on their link now.",
  sending: "Sending…",
  stagedSays: (c: { add: number; change: number; off: number }, drafts: number): string =>
    `Staged: ${[
      c.add ? `${c.add} added` : "",
      c.change ? `${c.change} changed` : "",
      c.off ? `${c.off} taken off` : "",
    ]
      .filter(Boolean)
      .join(
        ", ",
      )}${drafts ? `, ${drafts} as ${drafts === 1 ? "a draft" : "drafts"}` : ""}. Publish uploads the copies.`,
  heldOut: (n: number): string =>
    `${n} ${n === 1 ? "picture is" : "pictures are"} left out of this Stage:`,
  asDrafts: "Stage them anyway, as drafts the site doesn't show until they have alt text",
  besides: "Stage also changes:",
  newTags: (tags: readonly string[]): string =>
    `New tags join the site's labels: ${tags.join(", ")}`,
  newGear: (gear: string): string => `Gear: ${gear}`,
  pageFacts: (facts: readonly string[]): string => `This page's facts: ${facts.join(", ")}`,
  saveEdits: "Save edits",
  waitingEdits: (n: number): string =>
    `${n} ${n === 1 ? "edit waits" : "edits wait"} to be written into the photo files.`,
  heldEdit: (title: string): string => `${title}: waiting for Save edits.`,
  discard: "Discard edits",
  discarded: "Edits discarded. The photo files are as they were.",
  waitAway: (n: number): string =>
    `${n} ${n === 1 ? "edit" : "edits"} made on the site ${n === 1 ? "waits" : "wait"} for ${n === 1 ? "its picture's" : "their pictures'"} folder: Save edits offers ${n === 1 ? "it" : "them"} once the folder is attached and plugged in.`,
  editsOf: (n: number): string => `${n} edits to pictures`,
  saveSays: (files: number): string =>
    `These go into ${files} photo ${files === 1 ? "file" : "files"}:`,
  saveThen: "They're written into your original files. Stage then carries them to the page.",
  writeN: (files: number): string => `Write into ${files} ${files === 1 ? "file" : "files"}`,
  saving: "Writing…",
  savedSays: (files: number): string =>
    `Written into ${files} photo ${files === 1 ? "file" : "files"}. Stage carries them to the page.`,
  nothing: "nothing",
  conflictsHead: "These stay as they are, since the edits set them back and forth:",
  conflictOf: (field: string, name: string, values: readonly string[]): string =>
    name ? `${field} of ${name}: ${values.join(", ")}` : values.join(", "),
  failedHead: (failed: number, written: number): string =>
    `${failed} ${failed === 1 ? "file" : "files"} couldn't be written${written ? `; the other ${written} ${written === 1 ? "was" : "were"}` : ""}. The edits to ${failed === 1 ? "it" : "them"} still wait in Save edits:`,
  failedOf: (name: string, error: string): string => `${name}: ${error}`,
  saveOnSite: (n: number): string =>
    `On the site, for ${n} ${n === 1 ? "picture" : "pictures"} with no folder here:`,
  saveOnSiteThen: (gallery: boolean): string =>
    gallery
      ? "The client sees them on their link at once. They go into the photos' own files once their folders are attached."
      : "The dev site shows them at once, and they go out with Publish. They go into the pictures' own files once their folders are attached.",
  writeBoth: (files: number, site: number): string =>
    `${files ? `Write into ${files} ${files === 1 ? "file" : "files"} and` : "Write"} on the site for ${site}`,
  savedBoth: (files: number, site: number): string =>
    `${files ? `Written into ${files} photo ${files === 1 ? "file" : "files"}, and` : "Written"} on the site for ${site} ${site === 1 ? "picture" : "pictures"}.`,
  /** Back to the grid, where no panel Back steps there (a client gallery's screen). */
  back: "Back to pictures",
  detailsOf: (name: string): string => `Picture ${name}`,
  alt: "Alt text",
  caption: "Caption",
  altOf: (name: string): string => `Alt text of ${name}`,
  captionOf: (name: string): string => `Caption of ${name}`,
  onSiteOnly:
    "Only the site has this picture: Save edits stages its words for Publish, and writes them into its files once its folder is attached.",
  onGalleryOnly:
    "Only the client gallery has this photo: it keeps tags, the town and the time. Attach its folder (Add pictures) for its words.",
  tags: "Tags",
  noTags: "No tags.",
  group: { who: "Who", what: "What", scene: "Scene" },
  tagGroup: "Tag group",
  newTag: "New tag",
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
  addCover: "Add to the cover slideshow",
  firstCover: "Show it first",
  unCover: "Take off as cover",
  offSlideshow: "Take out of the cover slideshow",
  coverSet: "Cover set.",
  coverOff: "Taken off the covers.",
  takeOff: "Take off the page",
  putBack: "Put back on the page",
  tookOff: (name: string): string => `${name} goes at the next Stage.`,
  putBackDone: (name: string): string => `${name} comes back at the next Stage.`,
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
  sendFirst: "Send its photos first (Photos, then Send): then it can be shown and linked to.",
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
  state: { live: "Live", expired: "Expired", revoked: "Revoked" },
  made: (day: string): string => `made ${day}`,
  ends: (day: string, gone: boolean): string => `${gone ? "ended" : "ends"} ${day}`,
  endless: "no end",
  downloads: "downloads",
  viewOnly: "view only",
  shares: (n: number): string => (n === 1 ? "1 share" : `${n} shares`),
  copy: "Copy",
  copyOf: (name: string): string => `Copy the link “${name}”`,
  copied: "Copied.",
  copyFailed: "Couldn't copy: the browser refused.",
  revoke: "Revoke",
  revokeOf: (name: string): string => `Revoke the link “${name}”`,
  revokeSays: (name: string): string =>
    `Revoke the link “${name}”? It and every share it made stop working within a minute, for good.`,
  revokeIt: "Revoke it",
  revoked: "Revoked.",
  onDev: "(On the dev bucket.)",
  newLink: "New link",
  allowDownloads: "Let the client download the originals",
  days: "Days it works",
  noEnd: "No end",
  note: "Note",
  noteHelp: "Who it's for",
  lookFirst: "Look first",
  newSays: (download: boolean, days: number | undefined): string =>
    `A link that ${download ? "lets the client download the originals" : "shows the photos only"}${days ? `, for ${days} ${days === 1 ? "day" : "days"}` : ", with no end"}.`,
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
        ? `Deletes its ${d.hosted === 1 ? "file" : `${d.hosted} files`} from the client bucket at once${d.links.length ? ` and revokes ${d.links.length === 1 ? "its link" : `its ${d.links.length} links`}` : ""}.`
        : "Forgets it here: nothing of it is in the client bucket.",
      d.folders.length ? "Its folders and their photos stay on this machine." : "",
      "This can't be undone.",
    ]
      .filter(Boolean)
      .join(" "),
  typeToDelete: (path: string): string => `Type ${path} to delete it`,
  shortName: "Short name",
  fromTitle: "From the title",
  shortNameHelp:
    "Its address in the client bucket. It can't change once made: a new name is a new gallery.",
  noFolder: "No folder picked yet.",
  pickFolder: "Pick a folder",
  newGallerySays: (path: string, folders: readonly string[], titled?: string): string =>
    `Makes ${path} from ${folders.join(", ")}.${titled ? ` Its title goes in ${titled}.` : ""} Nothing goes to the client bucket until its first Send.`,
  makeIt: "Make it",
} as const;

/** Places and times, a page's pictures on a map and in a table, and the location history. */
export const PLACE_WORDS = {
  open: "Places and times",
  heading: "Places and times",
  back: "Back to pictures",
  map: "Map of the pictures with a place",
  mapHelp: "Pick pictures on the map or in the table below.",
  noMap: "The map can't be drawn here (this browser has no WebGL). The table still works.",
  table: "Pictures, their times and places",
  picture: "Picture",
  time: "Time",
  place: "Place",
  pickAll: "Pick every picture",
  pickOne: (name: string): string => `Pick ${name}`,
  picked: (n: number, all: number): string =>
    n ? `${n} of ${all} picked` : "Pick pictures to change their place or time.",
  cloudOnly: (n: number): string =>
    `${n} ${n === 1 ? "picture is" : "pictures are"} only in the cloud: attach ${n === 1 ? "its folder" : "their folders"} (Add pictures) to change ${n === 1 ? "it" : "them"} here.`,
  noPlace: "No place",
  noTime: "No time",
  namedOnly: (n: number): string =>
    `${n === 1 ? "1 picture has" : `${n} pictures have`} a place by name only, with no point, so no pin: find ${n === 1 ? "its" : "their"} town below and put ${n === 1 ? "it" : "them"} there to pin ${n === 1 ? "it" : "them"}.`,
  history: "Show my location history",
  historyNone: "No location history yet: add a Timeline export in Settings, Location history.",
  historyEmpty: "Your location history has nothing in these pictures' days.",
  historyUnread: (why: readonly string[]): string =>
    `Some location history can't be read: ${why.join("; ")}`,
  setPlace: "Place",
  placeHelp: "A town, or a point as lat, lon.",
  find: "Find",
  notFound: (q: string): string => `No town called ${q}.`,
  putHere: (n: number): string => `Put ${n === 1 ? "it" : `these ${n}`} here`,
  fill: "Fill places from my location history",
  filling: "Looking…",
  fillSays: (n: number, gaps: number): string =>
    `${n ? `${n} ${n === 1 ? "place found" : "places found"}` : "No places found"}${gaps ? `; ${gaps} left with none` : ""}.`,
  keepFound: (n: number): string => `Keep ${n === 1 ? "it" : `these ${n}`}`,
  shift: "Shift the time by",
  shiftHelp: "Such as +1h, -30m or +1d2h.",
  shiftIt: "Shift",
  badShift: "Write a shift such as +1h or -30m.",
  zone: "Time zone",
  zoneHelp: "An offset such as +02:00, or a zone such as Europe/Paris.",
  keepMoment: "keeping the moment",
  keepClock: "keeping the clock reading",
  keepMomentHelp: "Keep the moment (the clock reading moves)",
  keepClockHelp: "Keep the clock reading (the moment moves)",
  setZone: "Set the zone",
  badZone: "Write an offset such as +02:00 or a zone name such as Europe/Paris.",
  fromPlace: "Zone from each picture's place",
  noChange: "Nothing changes: the pictures already have that.",
  held: (n: number): string =>
    `${n} ${n === 1 ? "edit waits" : "edits wait"} for Save edits on the Pictures row.`,
  placeSet: (town: string, n: number): string =>
    `Place ${town}: ${n} ${n === 1 ? "picture" : "pictures"}`,
  shifted: (by: string): string => `Time ${by}`,
  zoned: (zone: string, keep: string): string => `Zone ${zone}, ${keep}`,
  filled: (name: string, why: string): string => `Place for ${name} (${why})`,
  zonedFromPlace: (zone: string, keep: string): string => `Zone from place ${zone}, ${keep}`,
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
  badShift: "Write a shift such as +1h or -30m.",
  badZone: "Write an offset such as -03:00 or a zone such as Europe/Paris.",
  nothing: "Nothing changes.",
  more: (n: number): string => `+${n} more`,
  apply: (n: number): string => `Shift ${n}`,
  cancel: "Cancel",
  shifted: (n: number): string => `Time shifted for ${n} ${n === 1 ? "picture" : "pictures"}`,
  // Set place
  setPlace: "Set place",
  find: "Find",
  findHint: "Town, or lat, lon",
  notFound: (q: string): string => `No town called ${q}.`,
  putHere: (n: number): string => `Put ${n} here`,
  siteTown: "Pictures on the site only keep the town, not the exact spot.",
  acceptGuesses: (n: number): string => `Accept ${n} ${n === 1 ? "guess" : "guesses"}`,
  placed: (n: number): string => `Place set for ${n} ${n === 1 ? "picture" : "pictures"}`,
  accepted: (n: number): string => `${n} ${n === 1 ? "guess" : "guesses"} accepted`,
  // The view
  location: "Location",
  locationTip: "Where your location history puts you each hour.",
  noHistory: "No location history for these days. Add one in Settings, Location history.",
  noCamera: "Unknown camera",
  phone: "Phone",
  cameraCount: (n: number): string => `${n}`,
  zoneNone: "no zone",
  camerasSwitch: "Cameras",
  map: "Map",
  noPlaceCount: (n: number): string => `${n} without a place`,
  clockOff: (shift: string, zone?: string): string => `${shift}${zone ? ` · ${zone}` : ""}`,
  clockWhy: (n: number, other: string): string =>
    `Reads off against the ${other} at ${n} shared ${n === 1 ? "moment" : "moments"}:`,
  applyClock: "Apply",
  applyClockTip: (n: number): string =>
    `Shift all ${n} of this camera's pictures. To shift only some, select them and use Shift time.`,
  dismiss: "Not now",
  noTime: "No time",
  noTimeTip: "No capture time, so not in the rows. Select them to set one.",
  day: (date: string): string => date,
  hour: (h: string): string => `${h}:00`,
  open: (name: string): string => `Open ${name}`,
  select: (name: string): string => `Select ${name}`,
  empty: "No pictures with a time match the filter.",
  noMap: "The map can't be drawn here (this browser has no WebGL).",
  mapLabel: "Map of the pictures",
  guessPin: "Best guess: confirm it",
  selectWithout: "Select the pictures with no place",
  zoneOfRows: "The rows' time zone",
  history: "history",
  fromPictures: "from the pictures",
  clockApplied: (camera: string, n: number): string =>
    `${camera} clock shifted for ${n} ${n === 1 ? "picture" : "pictures"}`,
  clockOffShort: "Clock looks off",
  noTimeCount: (n: number): string => `${n} without a time`,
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
  writesHelp: "Dev sends Sync and site edits to the dev site, to try them out.",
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
  keywords: (list: string): string => `Plain keywords: ${list}`,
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
export const INCLUDE_WORDS = {
  pageLabel: "Include, for the whole page",
  folderLabel: "Include, from this folder",
  kinds: {
    every: "Every file",
    "3": "Rated 3 stars or more",
    "4": "Rated 4 stars or more",
    label: "With a color label",
    keyword: "With a keyword",
    custom: "Custom",
  },
  help: {
    every: "Every picture and film in the folders.",
    "3": "Files you rated 3, 4 or 5 stars in Lightroom.",
    "4": "Files you rated 4 or 5 stars in Lightroom.",
    label: "Files with the color label you pick below.",
    keyword: "Files with the keyword you type below.",
  },
  unrecorded: (site: string): string =>
    `Include, for the whole page: the site's default (${site}). Its first Stage makes the page's record, and then the rule can be changed here.`,
  siteDefault: "The site's default",
  pageRule: "The page's rule",
  aboveNow: (above: string, now: string | undefined): string =>
    now ? `${above}: ${now}.` : `${above}.`,
  customHelp: 'Parts joined by commas: "3+ stars", "label Red", "keyword birds", "not private".',
  label: "Color label",
  keyword: "Keyword",
  custom: "Rule",
  apply: "Apply",
  savedPage: (rule: string | undefined): string =>
    rule
      ? `The page now takes ${rule}. The next Stage follows it.`
      : "The page now takes the site's default. The next Stage follows it.",
  savedFolder: (path: string, rule: string | undefined): string =>
    rule
      ? `${path} now gives ${rule}. The next Stage follows it.`
      : `${path} now follows the page's rule. The next Stage follows it.`,
} as const;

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
