// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a folder's files go: its routes, one for each item the folder is attached to. Which of its
 * files go there is the item's ticked list (ticked.ts), never the folder's settings. The app keeps
 * the routes in its local settings file, by album; sync and the statuses ask for a folder's routes
 * through {@link Routes}, so the core never reads that file itself.
 *
 * @module
 */

import { z } from "zod";

/** One place a folder's files go. */
export const routeSchema = z.strictObject({
  /** The item's page path; a client gallery's is `studio/clients/<name>`. */
  item: z.string(),
});

/** One place a folder's files go. */
export type Route = z.infer<typeof routeSchema>;

/** A folder's routes, by its absolute path; none for a folder attached to nothing. */
export type Routes = (folder: string) => readonly Route[];

/** No folder goes anywhere of its own: each goes to the item that has its files. */
export const NO_ROUTES: Routes = () => [];
