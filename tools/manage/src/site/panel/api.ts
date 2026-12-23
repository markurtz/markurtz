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
