// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's side of the tool's API, at /_manage/api/site on the dev site's own address. The
 * browser sends the launch's cookie with each call, since the panel is on the site's own page.
 *
 * @module
 */

import type { Edit, NoPage, PageLink, PageView } from "../document.ts";

export type { Edit, NoPage, PageLink, PageView, Row } from "../document.ts";

/** Where the panel's routes are. */
export const SITE_API = "/_manage/api/site";

/** What a write gave back: the page as it is now, or the file changed since it was read. */
export type Wrote =
  | { readonly ok: true; readonly page: PageView }
  | { readonly ok: false; readonly clash: true; readonly page: PageView | NoPage }
  | { readonly ok: false; readonly clash: false; readonly message: string };

/** A failed call's reason, as the server said it. */
const reasonOf = async (res: Response): Promise<string> => {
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

/** Writes edits into the page, over the version read as `stamp`. */
export const writePage = async (
  address: string,
  stamp: string,
  edits: readonly Edit[],
): Promise<Wrote> => {
  const res = await fetch(`${SITE_API}/page`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, stamp, edits }),
    // A write sent as the browser leaves the page still lands.
    keepalive: true,
  });
  if (res.ok) return { ok: true, page: (await res.json()) as PageView };
  if (res.status === 409) {
    const body = (await res.json()) as { page: PageView | NoPage };
    return { ok: false, clash: true, page: body.page };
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

/** What a write of a file other than page.yaml gave back: the file now, or a clash. */
export type WroteFile<T> =
  | { readonly ok: true; readonly file: T }
  | { readonly ok: false; readonly clash: boolean; readonly message: string; readonly file?: T };

/** Sends a write, and reads what came back. */
const put = async <T>(path: string, body: unknown, clashKey: string): Promise<WroteFile<T>> => {
  const res = await fetch(`${SITE_API}/${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (res.ok) return { ok: true, file: (await res.json()) as T };
  if (res.status === 409) {
    const got = (await res.json()) as Record<string, unknown>;
    return { ok: false, clash: true, message: String(got["error"]), file: got[clashKey] as T };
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
  readonly lists: readonly { readonly list: string; readonly values: readonly LabelValue[] }[];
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
