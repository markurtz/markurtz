// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where a folder's files go: its routes, one for each item the folder is attached to, each with an
 * optional select rule that overrides the item's own and the files, by name, that never go there.
 * The app keeps them in its local settings file, by album; sync and the statuses ask for a
 * folder's routes through {@link Routes}, so the core never reads that file itself.
 *
 * @module
 */

import { z } from "zod";
import { parseRule } from "./select.ts";

/** A select rule, checked as one. */
export const ruleField = z.string().refine(
  (text) => {
    try {
      parseRule(text);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'not a rule: use "N+ stars", "label <color>", "keyword <tag>" or "not <tag>"' },
);

/** One place a folder's files go. */
export const routeSchema = z.strictObject({
  /** The item's page path; a client gallery's is `studio/clients/<name>`. */
  item: z.string(),
  /** Which of its pictures go, overriding the item's own rule. */
  select: ruleField.optional(),
  /** Files, by name, that never go there from this folder. */
  skip: z.array(z.string().min(1)).default([]),
});

/** One place a folder's files go. */
export type Route = z.infer<typeof routeSchema>;

/** A folder's routes, by its absolute path; none for a folder attached to nothing. */
export type Routes = (folder: string) => readonly Route[];

/** No folder goes anywhere of its own: each goes to the item that has its files. */
export const NO_ROUTES: Routes = () => [];

/** Whether a file is on a route's skip list, by its name in any case. */
export const skips = (route: { readonly skip: readonly string[] }, name: string): boolean =>
  route.skip.some((s) => s.toLowerCase() === name.toLowerCase());
