// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site's name and description, shared by the page metadata and the heading.
 *
 * @module
 */

import data from "../site.json" with { type: "json" };

/** What the site says about itself. */
export interface Site {
  /** The project name, shown as the page title and heading. */
  readonly name: string;
  /** One line on what the project does, used as the page description. */
  readonly description: string;
}

/** This site's name and description, from `src/site.json`. */
export const site: Site = data;
