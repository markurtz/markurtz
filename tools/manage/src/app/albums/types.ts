// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The album model's types, shared by the server and the page: albums and their sections, the
 * folders attached to an album, and the pictures of an album, merged from the cloud and its
 * folders. The page imports this file too, so nothing here may reach Node.
 *
 * @module
 */

import type { ItemKind } from "@markurtz/media-contract/records";
import type { Facts } from "../../meta/facts.ts";
import type { Absent } from "../status.ts";
import type { Duplicate, Stack } from "../scan.ts";

/** An album's id: an item's page path (`studio/albums/antarctica`, `studio/clients/lee-party`). */
export type AlbumId = string;

/** The drop-down's sections, in order. */
export const SECTIONS = [
  "albums",
  "galleries",
  "projects",
  "recipes",
  "posts",
  "research",
] as const;

/** One section of the drop-down. */
export type SectionId = (typeof SECTIONS)[number];

/** The section each kind of item is listed in. */
export const SECTION_OF: Readonly<Record<ItemKind, SectionId>> = {
  // Home's own pictures, the site's, sit with the albums in the window.
  home: "albums",
  album: "albums",
  gallery: "galleries",
  project: "projects",
  experiment: "projects",
  recipe: "recipes",
  post: "posts",
  talk: "research",
  paper: "research",
};

/** A picture the cloud has, by where to ask for its thumbnail. */
export interface CloudRef {
  readonly album: AlbumId;
  /** The record's file number, or a client gallery's photo id. */
  readonly entry: string;
}

/** One row of the drop-down. */
export interface AlbumRow {
  readonly id: AlbumId;
  readonly section: SectionId;
  /** The item's kind. */
  readonly kind: ItemKind;
  readonly title: string;
  /** How many files the cloud has; none for an item nothing has been sent for yet. */
  readonly count: number;
  /** Left out of the site while set: a draft record. Client galleries are never drafts. */
  readonly draft: boolean;
  /** Set while nothing has been sent for it: no record, and no gallery in the bucket. */
  readonly empty?: true;
  /** The year it is filed under in its section, newest first: its newest picture's. */
  readonly year?: string;
  readonly cover?: CloudRef;
  /** How many of its pictures need Mark, from the last time its media was read; none unread. */
  readonly attention?: number;
  /** How many folders are attached to it. */
  readonly folders: number;
}

/** A folder attached to an album, as the album shows it. */
export interface AlbumFolder {
  readonly path: string;
  /** Connected when it is there, offline when it isn't (a drive unplugged). */
  readonly state: "connected" | "offline";
}

/** One folder beneath an attached folder, as its tree lists it. */
export interface Subfolder {
  /** Its path from the attached folder, such as `Day 2/Rejects`. */
  readonly path: string;
  /** How many files it holds, those of the folders beneath it included. */
  readonly files: number;
  /**
   * The albums it goes to when it is attached by itself, in which case it goes where it says and
   * the folders beneath it with it, so they aren't listed.
   */
  readonly attached?: readonly AlbumId[];
}

/** The folders beneath an attached folder, outermost first, each before those beneath it. */
export interface FolderTree {
  readonly path: string;
  /** Files directly in the folder itself. */
  readonly files: number;
  readonly subfolders: readonly Subfolder[];
  /** Set when the folder isn't there now (a drive unplugged): it has no tree to show. */
  readonly offline?: true;
}

/** Where a picture is: in the cloud and an attached folder, only in the cloud, or only here. */
export type Where = "both" | "cloud" | "local";

/** How the next Sync changes a picture against what the site has now. */
export type Mark = "new" | "changed" | "leaving";

/** What the cloud has of a picture: its record's file, or its client gallery's photo. */
export interface CloudEntry {
  readonly ref: CloudRef;
  /** The original's file name, as sync last saw it. */
  readonly name: string;
  readonly fingerprint?: string;
  readonly kind: "image" | "video" | "pdf" | "file";
  readonly width?: number;
  readonly height?: number;
  /** A draft, left out of the site. */
  readonly draft?: boolean;
  /** Its blurred preview, a tiny WebP data URI, for showing at once. */
  readonly preview?: string;
  /** Sent as HDR: the site has HDR copies of it. */
  readonly hdr?: true;
  /** The camera its record names, such as "EOS R8"; the cloud keeps no serial. */
  readonly camera?: string;
  /**
   * Where a film's 1080p copy plays from on the media host. A client gallery's films are private,
   * so they have none.
   */
  readonly film?: string;
}

/** One picture of an album: a stack of local files, a cloud entry, or both. */
export interface Picture {
  /** The stack's id (its leader's path) when it has local files, else `<album>#<key>`. */
  readonly id: string;
  readonly where: Where;
  /** Its facts: the files' when it has local files, else the cloud's. */
  readonly facts: Facts;
  /** Its day, `YYYY-MM-DD`, for grouping; none without a time. */
  readonly day?: string;
  /** How the next Sync changes it, when it does. */
  readonly mark?: Mark;
  /**
   * Its size in pixels as it is shown (turned by its orientation): the local leader's, else the
   * cloud copy's; none when neither is known. A view keeps each picture's shape by it.
   */
  readonly width?: number;
  readonly height?: number;
  /** Its local files, with where they stand; none for a picture only in the cloud. */
  readonly stack?: Stack;
  /** What the cloud has of it; none for a picture only here. */
  readonly cloud?: CloudEntry;
  /**
   * Why its files have no standing with the album, once the album was checked: a kind of file the
   * album doesn't take.
   */
  readonly outOf?: "kind";
  /** Its pixels' fingerprint, when known: its files' or its cloud copy's. */
  readonly fingerprint?: string;
  /**
   * Its facts as they will be: the files' (or the cloud's), then the edits held for Publish. Sync,
   * the blocked check, sections and covers all read this; `facts` stays what the file says.
   */
  readonly view: Facts;
  /** The facts of `view` that a held edit set, so a cell can say so. */
  readonly from?: Readonly<Partial<Record<keyof Facts, "held">>>;
  /** How it stands with the page, judged on `view`. */
  readonly standing: PictureStanding;
}

/** What a picture lacks that its page needs, in the panel's words for them. */
export type Need = "time" | "zone" | "place" | "words";

/**
 * How a picture stands with its page. On: on the site now, as it is. Up: goes up at the next Sync
 * (new, or changed). Blocked: ticked, but lacks something. Off: not ticked, or leaving the site.
 */
export interface PictureStanding {
  readonly state: "on" | "up" | "blocked" | "off";
  /** On the album's ticked list. */
  readonly ticked: boolean;
  /** For blocked: the gaps, from `view`. */
  readonly needs?: readonly Need[];
  /** For blocked: any other reason, in the panel's words ("no release for Ana"). */
  readonly why?: readonly string[];
  /** For off: not ticked, or unticked since the last Sync and so leaving the site. */
  readonly off?: "unticked" | "leaving";
  /** Ticked, but its file is gone from the album's folders (which are all here). */
  readonly missing?: true;
  /** A picture smaller than the site's smallest copy: it can't be shown well. */
  readonly tooSmall?: true;
  /**
   * In the page's record on this machine: it has its number and its web copies, so the dev site
   * draws it and a section or the covers can name it by number. Whether the live site has it yet
   * is Changes' to say.
   */
  readonly staged?: true;
}

/** How many of an album's pictures stand each way: the one count every stage and screen shows. */
export interface PictureCounts {
  readonly ticked: number;
  readonly on: number;
  readonly up: number;
  readonly blocked: number;
  readonly off: number;
  readonly missing: number;
}

/**
 * A picture as a change or a selection that must outlast a reread names it. A picture's `id`
 * changes when a drive is plugged in or out, or a new export leads its stack; this doesn't: the
 * same picture is one with a file, the cloud copy or the fingerprint in common.
 */
export interface PictureRef {
  /** Every local file of the picture; none for a picture only in the cloud. */
  readonly files: readonly string[];
  /** Its cloud copy, when it has one. */
  readonly cloud?: CloudRef;
  /** Its pixels' fingerprint, when known. */
  readonly fingerprint?: string;
}

/** A fact's value in a change: text, a list of tags, or none (cleared). */
export type FactValue = string | readonly string[] | undefined;

/**
 * A change waiting for the one review: an edit, or an accepted suggestion, to some pictures.
 * Every part of the window that changes facts (the panel, the table, the tag box, places and
 * times, cloud-only editing) collects this one shape, and the review writes it.
 */
export interface Change {
  readonly id: string;
  /** What it does, in words, such as "Who: add Ana". */
  readonly title: string;
  /** Facts set to a new value, by name (`alt`, `taken`, `zone`, `town`, `who`, …). */
  readonly set: Readonly<Record<string, FactValue>>;
  /** Tags added, each its full path such as `who|Family|Ana`. */
  readonly add: readonly string[];
  /** Tags taken away, the same way. */
  readonly remove: readonly string[];
  /** The pictures, each with the values the change replaces, for the review and Put back. */
  readonly targets: readonly {
    readonly ref: PictureRef;
    readonly was: Readonly<Record<string, FactValue>>;
  }[];
  /** An edit made by hand, or a suggestion accepted. */
  readonly source: "edit" | "suggestion";
  /** Why, for a suggestion: such as "Timeline" or "neighbor IMG_2101". */
  readonly reason?: string;
  /** The album it was collected in, which the list names and the review reads again. */
  readonly album?: AlbumId;
}

/** The reason a cloud edit carries once it is offered back as a change for the files. */
export const MADE_IN_CLOUD = "made in the cloud";

/** An album's media: the merged pictures and what is wrong with reading them. */
export interface AlbumMedia {
  readonly album: AlbumId;
  /** In time order, those with no time last. */
  readonly pictures: readonly Picture[];
  /** Files the cloud has that an attached folder lacks. */
  readonly absent: readonly Absent[];
  /** Folders that are attached but not there now. */
  readonly offline: readonly string[];
  readonly problems: readonly string[];
  /** Why the album's files couldn't be checked against it, when they couldn't. */
  readonly unchecked?: { readonly reason: string; readonly noRecord?: true };
  /** Pairings the readers weren't sure of, and files no stack holds. */
  readonly unsure: readonly string[];
  readonly duplicates: readonly Duplicate[];
  readonly counts: PictureCounts;
  /** Files in the folders that no picture shows (a film an album doesn't take, notes, hidden
   * files), by their path from the folder that holds them. */
  readonly skipped: { readonly count: number; readonly names: readonly string[] };
  /** The ticked list's stamp, for a tick's write to name. */
  readonly ticked: { readonly stamp: string };
}
