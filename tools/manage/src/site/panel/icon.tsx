// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A glyph of the site's icon set, decorative: the control it sits in carries its name.
 *
 * @module
 */

import { icon } from "@markurtz/icons";

export const Icon = ({ name, flip }: { readonly name: string; readonly flip?: boolean }) => (
  // The library's own markup: its glyphs, decorative here, the button carries the name.
  <span
    className={flip ? "icon-box flip" : "icon-box"}
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: icon(name) }}
  />
);
