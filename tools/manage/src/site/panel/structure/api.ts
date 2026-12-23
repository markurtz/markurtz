// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's side of the entries routes: a kind's entries in the site's order, and a new order for
 * a list page's entries.
 *
 * @module
 */

import { SITE_API } from "../api.ts";
import type { Entries, Entry } from "../../entries.ts";

export type { Entries, Entry } from "../../entries.ts";

/** A failed call's reason, as the server said it. */
const reasonOf = async (res: Response): Promise<string> => {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : res.statusText;
  } catch {
    return res.statusText;
  }
};

/** The entries of some kinds, narrowed as a list's `where` says. */
export const readEntries = async (
  kinds: readonly string[],
  where?: Readonly<Record<string, unknown>>,
): Promise<Entries> => {
  const query = new URLSearchParams({ kinds: kinds.join(",") });
  if (where && Object.keys(where).length > 0) query.set("where", JSON.stringify(where));
  const res = await fetch(`${SITE_API}/entries?${query}`);
  if (!res.ok) throw new Error(await reasonOf(res));
  return (await res.json()) as Entries;
};

/** Puts a list's entries in this order, over the versions read. */
export const writeOrder = async (entries: readonly Entry[]): Promise<void> => {
  const res = await fetch(`${SITE_API}/entries/order`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      folders: entries.map((e) => e.folder),
      stamps: Object.fromEntries(entries.map((e) => [e.folder, e.stamp])),
    }),
  });
  if (!res.ok) throw new Error(await reasonOf(res));
};
