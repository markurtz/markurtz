// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A client gallery as a kind of page: its gallery.yaml lays its page out in the short form every
 * page document uses, so the panel's rows edit it as they do a page. It is a kind of its own,
 * outside the site's kinds: galleries are no content folder, so the site and its guide never see
 * them.
 *
 * @module
 */

import type { Kind } from "@markurtz/content/kinds";

/** The kind's name, as a gallery's page view gives it. */
export const GALLERY = "gallery";

/** How a gallery's page goes: by when each photo was taken, or in the order written. */
export type Flow = "time" | "written";

/** A gallery's kind, for the way its page goes; the first text row is its intro. */
export const galleryKind = (flow: Flow = "time"): Kind => ({
  name: GALLERY,
  folder: "studio/clients/<slug>",
  shape: { flow, intro: true },
  form: "gallery",
  media: true,
  page: true,
  facts: () => ({}),
});
