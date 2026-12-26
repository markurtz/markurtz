// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Site manager's dev toolbar app. Astro gives it a shadow root of its own (so the site's styles
 * and the panel's can't touch each other) and a channel to the dev server. The Site manager button
 * on Astro's toolbar, or ⌥E anywhere on the site, opens and closes the panel; it opens again on the
 * next page the site shows, and Escape steps back a screen before it closes the panel. While the
 * panel is open, it holds the site's reload after a write (hold.ts, mount.tsx).
 *
 * @module
 */

import { defineToolbarApp } from "astro/toolbar";
import { CHANGED_EVENT, mount, type Mounted } from "./mount.tsx";

/** The panel this page shows, once Astro has started the app. */
let mounted: Mounted | undefined;

export default defineToolbarApp({
  init(canvas, app, server) {
    // Started again on the same page, the panel before it goes with what it listened for.
    mounted?.dispose();
    mounted = mount(canvas, {
      toggle: (state) => app.toggleState({ state }),
      listen: (heard) => server.on<{ file: string }>(CHANGED_EVENT, (data) => heard(data.file)),
      reload: () => location.reload(),
    });
    app.onToggled(({ state }) => mounted?.toggled(state));
    mounted.start();
  },
  // Escape that stepped back a screen leaves the panel open.
  beforeTogglingOff: () => mounted?.closing() ?? true,
});
