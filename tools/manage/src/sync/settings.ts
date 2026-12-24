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
  /** Files, by name, that go there whatever the rule says: ticked in by hand. The skip list wins. */
  take: z.array(z.string().min(1)).optional(),
  /**
   * Set when no file of the folder goes there: a subfolder its attached folder leaves out. Its
   * files stay in sight, not included, as a skipped file does.
   */
  off: z.literal(true).optional(),
});

/** One place a folder's files go. */
export type Route = z.infer<typeof routeSchema>;

/** A folder's routes, by its absolute path; none for a folder attached to nothing. */
export type Routes = (folder: string) => readonly Route[];

/** No folder goes anywhere of its own: each goes to the item that has its files. */
export const NO_ROUTES: Routes = () => [];

/** Whether a file is on a route's skip list, by its name in any case, or the route takes none. */
/**
 * Whether a file goes to a place whatever its rule says: on the place's take list and not on its
 * skip list, which wins. Sync and the files' standings both ask this.
 */
export const goesAnyway = (
  route: {
    readonly skip: readonly string[];
    readonly take?: readonly string[] | undefined;
    readonly off?: true | undefined;
  },
  name: string,
): boolean =>
  !skips(route, name) && (route.take ?? []).some((s) => s.toLowerCase() === name.toLowerCase());

export const skips = (
  route: { readonly skip: readonly string[]; readonly off?: true | undefined },
  name: string,
): boolean => route.off === true || route.skip.some((s) => s.toLowerCase() === name.toLowerCase());
