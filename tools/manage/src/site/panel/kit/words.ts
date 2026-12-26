// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Every word the kit's parts show, in one place.
 *
 * @module
 */

export const KIT_WORDS = {
  /** The word a best guess shows beside its value, so it reads at a glance. */
  guess: "Guess",
  filled: "Filled for you",
  bestGuess: (why: string | undefined): string => (why ? `Best guess: ${why}` : "Best guess"),
  accept: "Accept",
  acceptOf: (label: string | undefined): string => `Accept ${label ?? "the guess"}`,
  onBoth: "On this Mac and the site",
  onMac: "On this Mac only",
  onSite: "On the site only",
  isNew: "New: goes up at Publish",
  isChanged: "Changed: updates at Publish",
  isBlocked: "Blocked",
  /** A chip's button, named for what goes when the chip is drawn with words alone. */
  takeOff: (what: string | number | undefined): string =>
    what === undefined ? "Take off" : `Take off ${what}`,
  backTo: (to: string): string => `Back to ${to}`,
  backKey: "Back (Esc)",
} as const;
