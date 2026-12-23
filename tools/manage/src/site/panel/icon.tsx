// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * An icon from the brand's set, as the panel draws it.
 *
 * @module
 */

import { icon } from "@markurtz/icons";

/**
 * One of the brand's icons, decorative: the button or line it sits in carries the name. `flip`
 * turns it upside down, such as a chevron for Move up.
 */
export const Icon = ({ name, flip }: { readonly name: string; readonly flip?: boolean }) => (
  // The library's own markup: its glyphs.
  <span
    className={flip ? "icon-box flip" : "icon-box"}
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: icon(name) }}
  />
);
