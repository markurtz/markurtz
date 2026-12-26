// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The dev server's content problems, by the address of the page each costs. A build stops at the
 * first one; the dev server keeps serving, so one bad page costs only the page it belongs to: that
 * page answers with its problem (src/middleware.ts), and every other page draws as usual. The
 * content loaders and the step that puts the collections together each keep their own list, and
 * replace it on every run, so a fixed file clears its problem.
 *
 * @module
 */

import { resolve, sep } from "node:path";
import { dirOf } from "@markurtz/content/kinds";
import { hostedSlug } from "./load.ts";
import { ContentError, type Report } from "./problems.ts";

/** Shared by the content loaders and the pages, which the dev server runs as separate modules. */
const KEY = Symbol.for("markurtz.content.dev-issues");

type Lists = Map<string, ReadonlyMap<string, ContentError>>;

const lists = (): Lists => {
  const held = globalThis as { [KEY]?: Lists };
  held[KEY] ??= new Map();
  return held[KEY];
};

/** An address without the slash at its end, so `/blog/` and `/blog` are one page. */
const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, "") : path);

/**
 * Replaces one source's problems: a loader's, or the collections' checks as a whole.
 *
 * @param source Who found them, such as `software-pages`.
 * @param issues Each problem by the address of the page it costs, without a slash at its end;
 *   kept as given, so the source can add to it as it finds more.
 */
export const setIssues = (source: string, issues: ReadonlyMap<string, ContentError>): void => {
  lists().set(source, issues);
};

/** The problem that costs the page at an address, if there is one. */
export const issueAt = (path: string): ContentError | undefined => {
  const at = trimmed(path);
  for (const issues of lists().values()) {
    const found = issues.get(at);
    if (found) return found;
  }
  return undefined;
};

/** The kinds whose entries are cards on a list, with no page of their own. */
const CARD_ONLY = (["experience", "software", "research", "talk"] as const).map(dirOf);

/**
 * The page that shows a content folder: its own page, or, for an entry with no page of its own,
 * the list that shows it (a role is on Professional, a post elsewhere on the blog).
 *
 * @param folder The folder inside the content folder, such as `lab/projects/coffee-table`.
 * @param own Whether entries of its kind have pages of their own.
 */
export const pageOfFolder = (folder: string, own: boolean): string => {
  // Home's folder is the site's first page.
  if (folder === "home") return "/";
  const posts = `${dirOf("post")}/`;
  if (folder.startsWith(posts))
    return own ? `/blog/${hostedSlug(folder.slice(posts.length))}` : "/blog";
  // A paper, talk, role or software entry is a card on its list, whatever file of its folder is wrong.
  if (own && !CARD_ONLY.some((dir) => folder.startsWith(`${dir}/`))) return `/${folder}`;
  const list = folder.split("/").slice(0, -1).join("/");
  return list === dirOf("experience") ? "/professional" : `/${list}`;
};

/** Where each collection's entries live, and whether they have pages of their own. */
const COLLECTION_DIRS: Readonly<Record<string, readonly [dir: string, own: boolean]>> = {
  roles: [dirOf("experience"), false],
  education: [dirOf("experience"), false],
  software: [dirOf("software"), false],
  research: [dirOf("research"), false],
  talks: [dirOf("talk"), false],
  projects: [dirOf("project"), true],
  studio: [dirOf("album"), true],
  // A post's own problems name its page.yaml or media.yaml; one named by id is on the blog's list.
  posts: [dirOf("post"), false],
};

/**
 * Sorts the collections' problems by the page each costs, from the names their lines start with:
 * an item's media.yaml or page.yaml (`studio/albums/antarctica/media.yaml: …`), else an entry's
 * id in its collection (`coffee-table: …`). A line that names neither costs no page: it is only
 * logged.
 *
 * @param file The file or folder the problems were found in.
 * @param collection The collection, when the lines name its entries.
 * @param lines One line per problem.
 */
export const byPage = (
  file: string,
  collection: string | undefined,
  lines: readonly string[],
): Map<string, ContentError> => {
  const pages = new Map<string, string[]>();
  for (const line of lines) {
    const name = line.slice(0, Math.max(0, line.indexOf(": ")));
    const item = /^(.+)\/(?:media|page)\.yaml$/.exec(name)?.[1];
    const dir = collection === undefined ? undefined : COLLECTION_DIRS[collection];
    const page =
      item !== undefined
        ? pageOfFolder(item, true)
        : dir && name !== ""
          ? pageOfFolder(`${dir[0]}/${name}`, dir[1])
          : undefined;
    if (page !== undefined) pages.set(page, [...(pages.get(page) ?? []), line]);
  }
  return new Map([...pages].map(([page, found]) => [page, new ContentError(file, found)]));
};

/**
 * Somewhere for the collections' checks to hand their problems (assemble's `report`): each is
 * logged and held for the page it costs, replacing what this source held before.
 *
 * @param source Who finds them, such as `assemble`.
 */
export const reportByPage = (source: string): Report => {
  const found = new Map<string, ContentError>();
  setIssues(source, found);
  return (error, collection) => {
    console.error(String(error));
    for (const [page, e] of byPage(error.file, collection, error.issues)) {
      const held = found.get(page);
      found.set(page, held ? new ContentError(held.file, [...held.issues, ...e.issues]) : e);
    }
  };
};

/**
 * Runs a read that stops at its first problem: the recipes, the experiments, the guides, the cup
 * weights. A build lets the problem through and stops. The dev server logs it, holds it for the
 * list that shows the kind and for the entry's own page when the problem names its folder, and
 * goes on with `empty`, so every other page still draws.
 *
 * @param source Who reads, such as `recipes`; a clean read clears what it held.
 * @param list The address of the list that shows the kind, such as `/lab/recipes`.
 * @param root The content folder the read's files sit in.
 * @param read The read.
 * @param empty What the pages get while the problem stands.
 * @param dev Whether the dev server is running.
 */
export const heldRead = <T>(
  source: string,
  list: string,
  root: string,
  read: () => T,
  empty: T,
  dev: boolean,
): T => {
  if (!dev) return read();
  try {
    const found = read();
    setIssues(source, new Map());
    return found;
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    console.error(String(error));
    const inside = error.file.startsWith(`${root}/`) ? error.file.slice(root.length) : "";
    const entry = new RegExp(`^${list}/[^/]+(?=/)`).exec(inside)?.[0];
    setIssues(source, new Map([list, ...(entry ? [entry] : [])].map((page) => [page, error])));
    return empty;
  }
};

/** How long the dev server waits after a file changes before reading again, so one save is one read. */
const RELOAD_WAIT_MS = 40;

/**
 * A reload that never runs twice at once: calls while it waits become one run, and a call while it
 * runs is one more run after it, so the last run always reads the latest files and no older run
 * can finish after a newer one.
 *
 * @param run The reload.
 * @param wait How long to wait for more calls before running.
 * @returns What to call when something changed.
 */
export const oneAtATime = (run: () => Promise<void>, wait = RELOAD_WAIT_MS): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  const start = async (): Promise<void> => {
    running = true;
    try {
      await run();
    } finally {
      running = false;
      if (again) {
        again = false;
        void start();
      }
    }
  };
  return () => {
    if (running) {
      again = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => void start(), wait);
  };
};

/** Whether a path is a folder or a file inside it, and not a neighbor whose name starts the same. */
export const inFolder = (folder: string, path: string): boolean => {
  const root = resolve(folder);
  const at = resolve(path);
  return at === root || at.startsWith(`${root}${sep}`);
};
