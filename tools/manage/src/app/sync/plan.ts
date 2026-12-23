// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One album's Sync: what the album's folders send to it, sorted into four lists (To send, To
 * update, To remove, To write back), and the run that does exactly that.
 *
 * Only the files whose nearest folder of the settings goes to this album are read, with that
 * folder's own select rule and skip list, so a folder nested inside an attached one that goes
 * elsewhere (another album) never reaches this album: the Sync matches the
 * middle's preview. What leaves is what the preview marks Leaving: published pictures the rule
 * now leaves out, removed by their cloud entries (a file number or a photo id), never by name.
 *
 * @module
 */

import { existsSync } from "node:fs";
import { keys } from "@markurtz/media-contract/gallery";
import { dirname } from "node:path";
import type { MediaRecord } from "@markurtz/media-contract/records";
import { itemOf, readRecord } from "../../catalog/records.ts";
import { gather } from "../../meta/files.ts";
import { InputError, type Job, noDevHost } from "../../shared/job.ts";
import type { GalleryPlan, GalleryResult } from "../../sync/gallery.ts";
import { goesLive } from "../../sync/record.ts";
import { type FilesRemoved, removeFiles } from "../../sync/remove.ts";
import { type Routes } from "../../sync/settings.ts";
import {
  type ItemPlan,
  type ItemResult,
  planSync,
  recordAfter,
  sendSync,
  type SyncPlan,
  type TagMode,
} from "../../sync/send.ts";
import { albumMedia, type CloudSide } from "../albums/media.ts";
import { isIn, type Local, routesOf } from "../albums/local.ts";
import type { AlbumId, Change, Picture } from "../albums/types.ts";
import type { PageDraft } from "../page/edits.ts";
import { replay } from "../page/edits.ts";
import {
  galleryFolderIn,
  leavingIn,
  planPage,
  type PageWritten,
  readPage,
  writePage,
} from "../page/file.ts";
import type { Scanner } from "../scan.ts";

/** Outcomes that send nothing: the file is already there as it is, or isn't in the folder. */
const IDLE = new Set(["same", "missing"]);

/** One item's part of a sync, as the page shows it: what it does, without what sending needs. */
const itemView = (p: ItemPlan) => ({
  kind: p.kind,
  path: p.path,
  folder: p.folder,
  ...(p.makes ? { makes: p.makes.path } : {}),
  ...(p.starts ? { starts: p.starts } : {}),
  rule: p.rule,
  counts: p.counts,
  leftOut: p.leftOut,
  kept: p.kept,
  gaps: p.gaps,
  unreleased: p.unreleased,
  newTags: p.newTags,
  newGear: p.newGear,
  albumFacts: p.albumFacts,
  ...(p.blocked ? { blocked: p.blocked } : {}),
});

/**
 * Whether this run leaves a gallery without its "Download all" zip: a photo left out of it (or
 * gone from the folder) counts as missing, and a gallery with a missing photo gets no zip, while
 * a change to its photos takes the old zip down.
 */
const dropsZip = (p: GalleryPlan): boolean =>
  p.todo &&
  p.gallerySteps.some((s) => s.outcome === "missing") &&
  (!p.hosted.includes(keys.zip(p.id)) ||
    p.gallerySteps.some(
      (s) =>
        !IDLE.has(s.outcome) && (s.outcome !== "repaired" || s.before?.file !== s.upload?.name),
    ));

/** One client gallery's part of a sync, as the page shows it. */
const galleryView = (p: GalleryPlan) => ({
  kind: p.kind,
  path: p.path,
  folder: p.folder,
  rule: p.rule,
  counts: p.counts,
  kept: p.kept,
  details: p.details,
  zip: p.zip,
  /** The run leaves the gallery with no "Download all", as a photo is left out. */
  noZip: dropsZip(p),
});

/** One picture in one of the four lists. */
export interface SyncLine {
  /** Its file's name, as the site will have it. */
  readonly name: string;
  /** The local file that goes up; none for a picture only the cloud has. */
  readonly file?: string;
  /** What happens to it: new, re-edited, repaired, renamed, details changed, or leaving. */
  readonly outcome: string;
  /** A renamed file's name before. */
  readonly was?: string;
  /**
   * A leaving picture's cloud entry, which removes it and names it in `stay`: the record's file
   * number, or the client gallery photo's id. Names can repeat in an album; this can't.
   */
  readonly entry?: string;
  /** Why it can't go in this Sync, such as "no alt text": listed unticked, and sent no further. */
  readonly held?: readonly string[];
  /** Held back from the site before (it lacked alt text), and going live in this Sync. */
  readonly live?: true;
  /** A To write back line's cloud edits, in words, such as "alt for IMG_1.jpg". */
  readonly edits?: readonly string[];
}

/** What Sync of one album does, in four lists, and each part as the sync works it out. */
export interface AlbumSync {
  readonly album: AlbumId;
  /** The host it goes to. */
  readonly host: string;
  readonly send: readonly SyncLine[];
  readonly update: readonly SyncLine[];
  readonly remove: readonly SyncLine[];
  /** Cloud-only edits waiting to be written into the files now that their folder is here. */
  readonly writeBack: readonly SyncLine[];
  /** Each item's and gallery's part: its rule, what stays here and why, and what blocks it. */
  readonly parts: readonly (ReturnType<typeof itemView> | ReturnType<typeof galleryView>)[];
  /** Attached folders that aren't here now: their files neither go nor leave. */
  readonly offline: readonly string[];
  /**
   * The page edits this Sync writes into the album's page document, by their titles, or why it
   * can't write them (the file changed since, or the page they make fails a check).
   */
  readonly page?: {
    readonly file: string;
    readonly edits: readonly string[];
    readonly refused?: string;
    /**
     * What the page names that this Sync takes away, which would fail the site's build: move or
     * delete it in Page first, or keep the pictures.
     */
    readonly leaving?: readonly string[];
  };
}

/** What a Sync is asked to do, beyond the album. */
export interface AlbumSyncInput {
  /** Pictures left out of this Sync, by every local file of each (unticked in the preview). */
  readonly leave?: readonly string[] | undefined;
  /** Pictures that stay on the site this time, though the rule leaves them out, by their entry. */
  readonly stay?: readonly string[] | undefined;
  readonly tagsMode?: TagMode | undefined;
  /** Send pictures and films that lack a time, place or alt text (each stays a draft without alt text). */
  readonly allowGaps?: boolean | undefined;
  /**
   * Send every file again, so its web copies go up anew. Each one goes through the checks again
   * and takes this run's tag choice, so a picture can be held back that went before.
   */
  readonly force?: boolean | undefined;
  /**
   * Pictures with cloud edits waiting to be written back that go in this Sync anyway, by their
   * entry. The rest are held back: sending their files would put back what the cloud edit changed.
   */
  readonly sendWaiting?: readonly string[] | undefined;
  /** The album's cloud edits waiting to be written back (read by the server, not sent by the page). */
  readonly waiting?: readonly Change[] | undefined;
  /** The album's page edits waiting to be written (read by the server, not sent by the page). */
  readonly page?: PageDraft | undefined;
}

/** Every step of a plan as a line, with its local file. */
const linesOf = (p: ItemPlan | GalleryPlan): SyncLine[] =>
  p.kind === "item"
    ? [
        ...p.diff.steps
          .filter((s) => !IDLE.has(s.outcome))
          .map((s): SyncLine =>
            Object.assign(
              { name: s.candidate?.name ?? "", outcome: s.outcome },
              s.candidate ? { file: s.candidate.file } : {},
              s.outcome === "renamed" && s.before ? { was: s.before.name } : {},
              goesLive(s.candidate, s.before, p.record) ? { live: true as const } : {},
            ),
          ),
        ...p.held.map((h): SyncLine => ({
          name: h.name,
          file: h.file,
          outcome: h.outcome,
          held: h.why,
        })),
      ]
    : p.gallerySteps
        .filter((s) => !IDLE.has(s.outcome))
        .map((s): SyncLine =>
          Object.assign(
            { name: s.upload?.name ?? "", outcome: s.outcome },
            s.upload ? { file: s.upload.file } : {},
            s.outcome === "renamed" && s.before ? { was: s.before.file } : {},
          ),
        );

/** The routes, narrowed to one album: a folder that goes there and elsewhere goes there only. */
export const onlyTo =
  (routes: Routes, album: AlbumId): Routes =>
  (folder) =>
    routes(folder).filter((r) => itemOf(r.item).path === album);

/**
 * The files a Sync of an album reads: every file of its connected folders whose nearest folder
 * of the settings goes to the album, less the pictures left out.
 */
export const filesFor = (
  local: Local,
  album: AlbumId,
  leave: readonly string[] = [],
): { files: string[]; offline: string[] } => {
  const folders = (local.albums[album] ?? []).map((f) => f.path);
  const outer = folders.filter((f) => !folders.some((o) => o !== f && isIn(f, o)));
  const here = outer.filter((f) => existsSync(f));
  const going = onlyTo(routesOf(local), album);
  const left = new Set(leave);
  return {
    files: gather(here).filter((f) => !left.has(f) && going(dirname(f)).length > 0),
    offline: outer.filter((f) => !here.includes(f)),
  };
};

/**
 * The album's pictures with cloud edits waiting to be written back whose files are here: each a
 * To write back line, with its edits in words. Their files are held out of a Sync unless asked
 * for, so a Sync never puts back what a cloud edit changed.
 */
const waitingHere = (pictures: readonly Picture[], waiting: readonly Change[]): SyncLine[] => {
  const edits = new Map<string, string[]>();
  for (const c of waiting) {
    const entry = c.targets[0]?.ref.cloud?.entry;
    if (entry !== undefined) edits.set(entry, [...(edits.get(entry) ?? []), c.title]);
  }
  return pictures.flatMap((p): SyncLine[] => {
    const own = p.cloud && p.stack ? edits.get(p.cloud.ref.entry) : undefined;
    return own && p.cloud && p.stack
      ? [
          {
            name: p.cloud.name,
            file: p.stack.id,
            outcome: "edited in the cloud",
            entry: p.cloud.ref.entry,
            edits: own,
          },
        ]
      : [];
  });
};

/** Every local file of a To write back line's picture. */
const heldFiles = (pictures: readonly Picture[], line: SyncLine): string[] =>
  pictures
    .filter((p) => p.cloud?.ref.entry === line.entry)
    .flatMap((p) => p.stack?.files.map((f) => f.file) ?? []);

/** The cloud entries of leaving lines. */
const entriesOf = (lines: readonly SyncLine[]): string[] => lines.map((l) => l.entry as string);

/** The page's part of a Sync: what it writes, or why it can't, and what it names that leaves. */
export const pagePart = (
  album: AlbumId,
  draft: PageDraft | undefined,
  after: MediaRecord | undefined,
  gone: ReadonlySet<string>,
  folder?: string,
): { ok: boolean; view: NonNullable<AlbumSync["page"]> } | undefined => {
  const read = readPage(album, folder);
  const edits = draft?.edits.map((e) => e.title) ?? [];
  const file = read.file ?? album;
  const leaving = leavingIn(replay(read.layout, draft?.edits ?? []).layout, gone);
  const also = leaving.length ? { leaving } : {};
  if (!draft) return leaving.length ? { ok: false, view: { file, edits, ...also } } : undefined;
  try {
    planPage(album, draft, after, folder, gone);
    // Edits that leave the page naming a picture that leaves would stop the site's build.
    return { ok: !leaving.length, view: { file, edits, ...also } };
  } catch (error) {
    return { ok: false, view: { file, edits, refused: (error as Error).message, ...also } };
  }
};

/** A Sync worked out: what the page shows, and what running it needs. */
export interface Planned {
  readonly view: AlbumSync;
  readonly plan: SyncPlan | undefined;
  /** What the removal's own preview lists, to confirm when it runs. */
  readonly removing: FilesRemoved | undefined;
  /** The page edits it writes, when they can be. */
  readonly page?: PageDraft;
  /** The album's record as the Sync leaves it, for the page's checks. */
  readonly after?: MediaRecord | undefined;
  /** The files the Sync takes away, by cloud entry: the page's covers go with them. */
  readonly leaving?: ReadonlySet<string>;
  /** A client gallery's folder, where its gallery.yaml holds its page. */
  readonly folder?: string | undefined;
}

/**
 * Works out one album's Sync, sending nothing.
 *
 * @throws InputError for an album with no folder attached, or one the sync can't send as it is
 *   set up.
 */
export const planAlbum = async (
  scanner: Scanner,
  local: Local,
  album: AlbumId,
  side: CloudSide,
  input: AlbumSyncInput = {},
  job: Job = {},
): Promise<Planned> => {
  const draft = input.page;
  if (!local.albums[album]?.length && !draft)
    throw new InputError(`${album} has no folder attached: add one to sync it`);
  // Checked here too: a Sync that only takes pictures away plans nothing to send.
  if (itemOf(album).kind !== "gallery") noDevHost(job, `syncing ${album}`);
  // What leaves is what the preview marks Leaving, so Sync does what the middle shows.
  const media = await albumMedia(scanner, local, album, side, { ...job, dryRun: true });
  const writeBack = waitingHere(media.pictures, input.waiting ?? []);
  const going = new Set(input.sendWaiting ?? []);
  const held = writeBack
    .filter((l) => !going.has(l.entry as string))
    .flatMap((l) => heldFiles(media.pictures, l));
  const { files, offline } = filesFor(local, album, [...(input.leave ?? []), ...held]);
  const stay = new Set(input.stay ?? []);
  const remove = media.pictures
    .filter((p) => p.mark === "leaving" && p.cloud && !stay.has(p.cloud.ref.entry))
    .map((p): SyncLine => {
      const cloud = p.cloud as NonNullable<typeof p.cloud>;
      return Object.assign(
        { name: cloud.name, outcome: "leaving", entry: cloud.ref.entry },
        p.stack ? { file: p.stack.id } : {},
      );
    });
  const leaving = new Set(remove.map((l) => l.entry as string));
  // A client gallery's page lives in its folder's gallery.yaml, and goes up in its gallery.json:
  // only once it is checked, and only with files to send it with.
  const gallery = itemOf(album).kind === "gallery";
  const folder = gallery ? galleryFolderIn(local.albums[album]) : undefined;
  const galleryPart = gallery ? pagePart(album, draft, undefined, leaving, folder) : undefined;
  const galleryPage =
    folder !== undefined && draft && galleryPart?.ok && files.length
      ? replay(readPage(album, folder).layout, draft.edits).layout
      : undefined;
  const plan = files.length
    ? await planSync(
        files,
        {
          routes: onlyTo(routesOf(local), album),
          ...(input.tagsMode === undefined ? {} : { tagsMode: input.tagsMode }),
          ...(input.allowGaps === undefined ? {} : { allowGaps: input.allowGaps }),
          ...(input.force === undefined ? {} : { force: input.force }),
          // What can't go is listed apart, unticked, and the rest goes.
          holdBlocked: true,
          ...(galleryPage && { galleryPage }),
        },
        job,
      )
    : undefined;
  const lines = plan?.items.flatMap(linesOf) ?? [];
  // By entry, never by name: two pictures of one album can share a file name.
  const removing = remove.length
    ? await removeFiles(album, entriesOf(remove), { ...job, dryRun: true }, "entry")
    : undefined;
  const now = readRecord(album);
  // The page is checked against the record as this Sync leaves it: what it sends in, what it
  // takes out.
  const sends = plan?.items.find((p): p is ItemPlan => p.kind === "item" && p.path === album);
  const sent = sends ? recordAfter(sends) : now;
  const after = sent && { ...sent, files: sent.files.filter((f) => !leaving.has(String(f.n))) };
  const page = gallery
    ? galleryPart && draft && galleryPart.ok && !files.length
      ? {
          ok: false,
          view: {
            ...galleryPart.view,
            refused: "its folder has no files to send, and its page goes up with them",
          },
        }
      : galleryPart
    : pagePart(album, draft, after, leaving, folder);
  return {
    ...(draft && page?.ok ? { page: draft, after, folder, leaving } : {}),
    view: {
      ...(page ? { page: page.view } : {}),
      album,
      host: plan?.host ?? "",
      send: lines.filter((l) => l.outcome === "new"),
      update: lines.filter((l) => l.outcome !== "new"),
      remove,
      writeBack,
      parts: plan?.items.map((p) => (p.kind === "item" ? itemView(p) : galleryView(p))) ?? [],
      offline,
    },
    plan,
    removing,
  };
};

/** What a Sync did: each item's and gallery's counts, and what left. */
export interface Synced {
  readonly sent: readonly (ItemResult | GalleryResult)[];
  readonly removed: FilesRemoved | undefined;
  /** The page edits written, when there were any. */
  readonly page?: PageWritten;
}

/**
 * Runs a Sync as it was planned: sends, takes out what its preview listed as leaving, then writes
 * the page's edits.
 *
 * @throws InputError when a file, record, gallery or page changed since the preview, or the page
 *   names a picture that leaves.
 */
export const runAlbum = async (
  planned: Planned,
  job: Job,
  onPage: (written: PageWritten) => void,
): Promise<Synced> => {
  const { album } = planned.view;
  // The page is checked first: one changed since the preview stops the Sync before anything goes.
  if (planned.page) planPage(album, planned.page, planned.after, planned.folder, planned.leaving);
  const leaving = planned.view.page?.leaving ?? [];
  if (leaving.length)
    throw new InputError(`${planned.view.page?.file ?? album}: ${leaving.join("; ")}`);
  const sent = planned.plan ? await sendSync(planned.plan, job) : [];
  const gone = planned.removing;
  const removed = gone
    ? await removeFiles(
        album,
        entriesOf(planned.view.remove),
        { ...job, confirm: gone.removed.map(String) },
        "entry",
      )
    : undefined;
  // Written last, once what it names is on the site: a send that fails leaves its edits waiting.
  const page =
    planned.page && writePage(album, planned.page, planned.after, planned.folder, planned.leaving);
  if (page) onPage(page);
  return { sent, removed, ...(page ? { page } : {}) };
};
