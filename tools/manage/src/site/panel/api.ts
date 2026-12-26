// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's side of the tool's API, at /_manage/api/site on the dev site's own address. The
 * browser sends the launch's cookie with each call, since the panel is on the site's own page.
 *
 * @module
 */

import type { HeldPage, PageChanges } from "../changes.ts";
import type { SaidKey } from "../said.ts";
import type { Edit, NoPage, PageView } from "../document.ts";
import type { PageLink } from "../files.ts";
import type { Happened } from "../history.ts";
import type { PublishPlan, Standing } from "../publish.ts";
import type { Publishing } from "../routes.ts";
import type { PageCheck } from "../integration.ts";
import type { StagedFile } from "../stage.ts";

export type { Edit, NoPage, PageView, Row } from "../document.ts";
export type { PageLink } from "../files.ts";
export type { FieldChange, FileChange, HeldPage, PageChanges } from "../changes.ts";
export type { Said, SaidKey } from "../said.ts";
export type { ToFill } from "../fill.ts";
export type { Need } from "../needs.ts";
export type { PageCheck, Published, Standing } from "../publish.ts";
export type { Publishing } from "../routes.ts";
export type { StagedFile } from "../stage.ts";

/** Where the panel's routes are. */
export const SITE_API = "/_manage/api/site";

/** Where the tool's other routes are: albums, pictures, edits, Stage. */
export const MANAGE_API = "/_manage/api";

/** What a write gave back: the page as it is now, or the file changed since it was read. */
export type Wrote =
  | { readonly ok: true; readonly page: PageView }
  | { readonly ok: false; readonly clash: true; readonly page: PageView | NoPage }
  | { readonly ok: false; readonly clash: false; readonly message: string };

/** A failed call's reason, as the server said it. */
export const reasonOf = async (res: Response): Promise<string> => {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : res.statusText;
  } catch {
    return res.statusText;
  }
};

/** The page an address shows. */
export const readPage = async (address: string): Promise<PageView | NoPage> => {
  const res = await fetch(`${SITE_API}/page?${new URLSearchParams({ address })}`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as PageView | NoPage;
};

/** Every page, for Search. */
export const readPages = async (): Promise<PageLink[]> => {
  const res = await fetch(`${SITE_API}/pages`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as PageLink[];
};

/** The lists of names other pages keep, by list (`toolkit`): each name by its key. */
export const readNames = async (): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> => {
  const res = await fetch(`${SITE_API}/names`);
  if (!res.ok) throw new Error(await reasonOf(res));
  const lists = (await res.json()) as Record<string, [string, string][]>;
  return new Map(Object.entries(lists).map(([list, pairs]) => [list, new Map(pairs)]));
};

/** Writes edits into the page, over the version read as `stamp`. */
export const writePage = async (
  address: string,
  stamp: string,
  edits: readonly Edit[],
): Promise<Wrote> => {
  const res = await fetch(`${SITE_API}/page`, sent({ address, stamp, edits }));
  if (res.ok) return { ok: true, page: (await res.json()) as PageView };
  if (res.status === 409) {
    const body = await clashOf(res);
    // A clash that doesn't bring the page as it is now is a refusal like any other.
    if (body["page"] === undefined) return { ok: false, clash: false, message: res.statusText };
    return { ok: false, clash: true, page: body["page"] as PageView | NoPage };
  }
  return { ok: false, clash: false, message: await reasonOf(res) };
};

/** site.yaml as written, and its version. */
export interface SiteFile {
  readonly raw: unknown;
  readonly stamp: string;
}

/** The settings, for Settings and the forms' label lists. */
export const readSettings = async (): Promise<SiteFile> => {
  const res = await fetch(`${SITE_API}/settings`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as SiteFile;
};

/**
 * What an album's pictures on the site were taken with, for each camera and lenses fact that says
 * otherwise or nothing: the facts form shows it as a best guess beside the field.
 */
export const readAlbumGear = (album: string): Promise<Readonly<Record<string, string>>> =>
  readJson(`/albums/gear?${new URLSearchParams({ id: album })}`, undefined, MANAGE_API);

/** A page's Cooklang file, as the panel edits it. */
export interface CookFile {
  readonly address: string;
  readonly file: string;
  readonly which: "recipe" | "guide";
  readonly text: string;
  readonly stamp: string;
}

/** The Cooklang file of the page an address shows. */
export const readCook = async (address: string): Promise<CookFile> => {
  const res = await fetch(`${SITE_API}/cook?${new URLSearchParams({ address })}`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as CookFile;
};

/** Stages one picture dropped on a page's place into the page's media. */
export const stagePicture = async (address: string, file: File): Promise<StagedFile> => {
  // The file is the body, as it is: the server writes it to disk as it arrives.
  const res = await fetch(
    `${SITE_API}/stage?${new URLSearchParams({ address, name: file.name })}`,
    {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    },
  );
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as StagedFile;
};

/**
 * The most a write may weigh and still be sent to outlive the page, in bytes: browsers refuse a
 * `keepalive` request once those in flight pass 64 KiB together.
 */
export const KEEPALIVE_MOST = 60_000;

/** A write as it is sent: one small enough still lands as the browser leaves the page. */
const sent = (body: unknown): RequestInit => {
  const text = JSON.stringify(body);
  return {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: text,
    ...(new TextEncoder().encode(text).length <= KEEPALIVE_MOST ? { keepalive: true } : {}),
  };
};

/** What a clash says, or nothing where its answer can't be read. */
const clashOf = async (res: Response): Promise<Record<string, unknown>> => {
  try {
    const got: unknown = await res.json();
    return got && typeof got === "object" ? (got as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** What a write of a file other than page.yaml gave back: the file now, or a clash. */
export type WroteFile<T> =
  | { readonly ok: true; readonly file: T }
  | { readonly ok: false; readonly clash: boolean; readonly message: string; readonly file?: T };

/** Sends a write, and reads what came back. */
const put = async <T>(path: string, body: unknown, clashKey: string): Promise<WroteFile<T>> => {
  const res = await fetch(`${SITE_API}/${path}`, sent(body));
  if (res.ok) return { ok: true, file: (await res.json()) as T };
  if (res.status === 409) {
    const got = await clashOf(res);
    return {
      ok: false,
      clash: true,
      message: typeof got["error"] === "string" ? got["error"] : res.statusText,
      file: got[clashKey] as T,
    };
  }
  return { ok: false, clash: false, message: await reasonOf(res) };
};

/** Writes the Cooklang file, over the version read as `stamp`. */
export const writeCook = (address: string, stamp: string, text: string) =>
  put<CookFile>("cook", { address, stamp, text }, "cook");

/** Writes changes into site.yaml, over the version read as `stamp`. */
export const writeSettings = (stamp: string, edits: readonly Edit[]) =>
  put<SiteFile>("settings", { stamp, edits }, "settings");

/** One value of a list of labels, with the pages that use it. */
export interface LabelValue {
  readonly value: string;
  readonly words: string;
  readonly pages: readonly string[];
}

/** Every list of labels, and the version of site.yaml they were read from. */
export interface Labels {
  readonly lists: readonly {
    readonly list: string;
    /** The name of the form field that takes it, such as Languages. */
    readonly field?: string;
    readonly values: readonly LabelValue[];
  }[];
  readonly stamp: string;
}

/** A change to one list: a value added, renamed or merged into another, or taken out. */
export type LabelChange =
  | { readonly add: string }
  | { readonly from: string; readonly to: string }
  | { readonly drop: string };

/** Every list of labels, with the pages that use each value. */
export const readLabels = async (): Promise<Labels> => {
  const res = await fetch(`${SITE_API}/labels`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as Labels;
};

/** Changes one list, and for a rename or merge every page and filter that uses the value. */
export const changeLabel = (stamp: string, list: string, change: LabelChange) =>
  put<Labels & { readonly changed: number }>("labels", { stamp, list, change }, "labels");
/** Changes: what differs from live, the checks in the way, the held marks, the staged pictures. */
export type ChangesView = Omit<PublishPlan, "ties" | "unfilled" | "every" | "changes"> &
  Partial<Pick<PublishPlan, "ties" | "unfilled" | "every">> & {
    readonly staged: number;
    /** Each page's changes, with how many picture edits it holds for Publish. */
    readonly changes: readonly ShownChanges[];
    /** The pages with picture edits held, as the tool reads them. */
    readonly held?: readonly HeldPage[];
  };

/** A page's changes as Changes shows them: its files, and the picture edits it holds. */
export type ShownChanges = PageChanges & { readonly held?: number };

/**
 * Changes with the held picture edits on their pages' cards: a page whose only change they are is
 * listed too, in its place by folder, the settings last.
 */
export const withHeld = (view: ChangesView): ChangesView => {
  const held = new Map((view.held ?? []).map((h) => [h.folder, h]));
  if (held.size === 0) return view;
  const listed = new Set(view.changes.map((p) => p.folder));
  const changes: ShownChanges[] = view.changes.map((p) => {
    const h = p.folder === undefined ? undefined : held.get(p.folder);
    return h ? Object.assign({}, p, { held: h.held }) : p;
  });
  for (const h of held.values())
    if (!listed.has(h.folder))
      changes.push({
        folder: h.folder,
        address: h.address,
        title: h.title,
        files: [],
        held: h.held,
      });
  return Object.assign({}, view, {
    changes: changes.toSorted((a, b) =>
      a.folder === undefined ? 1 : b.folder === undefined ? -1 : a.folder.localeCompare(b.folder),
    ),
  });
};

/** A JSON call's answer, or its reason as an error; the panel's routes unless `base` says. */
export const readJson = async <T>(
  path: string,
  init?: RequestInit,
  base: string = SITE_API,
): Promise<T> => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    ...(init?.body === undefined
      ? {}
      : {
          headers: {
            ...(init.headers as Record<string, string>),
            "Content-Type": "application/json",
          },
        }),
  });
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as T;
};

/** What differs from live, and what stands in Publish's way. */
export const readChanges = (): Promise<ChangesView> => readJson<ChangesView>("/changes");

/**
 * Puts a field, or a whole file, back as live has it, over the version read as `stamp`. The
 * answer is what differs now, or undefined when the file changed since (Changes reads again).
 */
export const undoChange = async (
  file: string,
  stamp: string | undefined,
  path?: readonly (string | number)[],
  said?: SaidKey,
): Promise<readonly PageChanges[] | undefined> => {
  const res = await fetch(`${SITE_API}/changes/undo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file,
      ...(stamp ? { stamp } : {}),
      ...(path ? { path } : {}),
      ...(said ? { said } : {}),
    }),
  });
  if (res.status === 409) return undefined;
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as PageChanges[];
};

/** Puts every file back as live has it; undefined when one changed since it was read. */
export const undoAll = async (
  files: readonly { file: string; stamp?: string }[],
): Promise<readonly PageChanges[] | undefined> => {
  const res = await fetch(`${SITE_API}/changes/undo-all`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files }),
  });
  if (res.status === 409) return undefined;
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as PageChanges[];
};

/** Deletes a new page as a whole, into the trash; undefined when it changed since it was read. */
export const deleteNewPage = async (
  folder: string,
  files: readonly { file: string; stamp?: string }[],
): Promise<readonly PageChanges[] | undefined> => {
  const res = await fetch(`${SITE_API}/changes/delete-page`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder, files }),
  });
  if (res.status === 409) return undefined;
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as PageChanges[];
};

/** What taking back a Publish puts back, read before anything is sent. */
export interface TakeBackPlan {
  readonly number: number;
  readonly title: string;
  readonly files: readonly { readonly file: string; readonly added: boolean }[];
}

/** Reads what taking back pull request `number` would put back; refused as the take back is. */
export const takeBackPlan = async (number: number): Promise<TakeBackPlan> => {
  const res = await fetch(`${SITE_API}/publish/take-back/${number}`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as TakeBackPlan;
};

/** Takes back a Publish that went live: opens the pull request that puts its pages back. */
export const takeBack = async (number: number): Promise<{ number: number; url: string }> => {
  const res = await fetch(`${SITE_API}/publish/take-back`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ number }),
  });
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as { number: number; url: string };
};

/** Puts what an undo took away back from the trash. */
export const putBack = async (trash: string): Promise<void> => {
  const res = await fetch(`${SITE_API}/changes/put-back`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trash }),
  });
  if (!res.ok) throw new Error(await reasonOf(res));
};

/** Where Publish stands. */
export const readPublishing = (): Promise<Publishing> => readJson<Publishing>("/publish");

/** Starts Publish; it runs on in the tool, and readPublishing follows it. */
export const startPublish = async (
  files: readonly { file: string; stamp?: string }[],
): Promise<Publishing> => {
  const res = await fetch(`${SITE_API}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files }),
  });
  // One runs already (a second press, or another window's): that run is the one to follow.
  if (res.status === 409) return readPublishing();
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as Publishing;
};

/** Puts a finished Publish aside, once its result has been seen, so the next can start. */
export const clearPublishing = (): Promise<Publishing> =>
  readJson<Publishing>("/publish/clear", { method: "POST", body: "{}" });

/** Where a published pull request stands: its checks, its merge, live. */
export const readPublished = (n: number): Promise<Standing> =>
  readJson<Standing>(`/published/${n}`);

/** Where this copy stands against main, or what bringing it up to date did. */
export type CatchUp =
  | { readonly state: "current" }
  | { readonly state: "behind" | "done"; readonly commits: number }
  | ({ readonly state: "refused"; readonly commits: number } & (
      | { readonly why: "branch"; readonly branch: string }
      | { readonly why: "ahead" }
      | { readonly why: "differs"; readonly files: readonly string[] }
    ));

/** Where this copy stands against main, as last fetched. */
export const readCatchUp = (): Promise<CatchUp> => readJson<CatchUp>("/catch-up");

/** Brings this copy up to date with main, when it safely can. */
export const startCatchUp = (): Promise<CatchUp> =>
  readJson<CatchUp>("/catch-up", { method: "POST", body: "{}" });

/** A line of History or Activity; Activity's name their page. */
export type Happening = Happened & { readonly address?: string; readonly title?: string };

/** Where the page's History is read, newest first. */
export const historyPath = (address: string): string =>
  `/history?${new URLSearchParams({ address })}`;

/** Where what happened across the site is read, newest first. */
export const ACTIVITY = "/activity";

/** Where what needs a person across the site is read. */
export const NEEDS = "/needs";
/**
 * Whether the site still draws a page, with its own words if not. A call that fails says nothing
 * against the page: the site's reload shows it as it is.
 */
export const checkPage = async (address: string): Promise<PageCheck> => {
  try {
    const res = await fetch(`${SITE_API}/check?${new URLSearchParams({ address })}`);
    return res.ok ? ((await res.json()) as PageCheck) : { ok: true };
  } catch {
    return { ok: true };
  }
};
