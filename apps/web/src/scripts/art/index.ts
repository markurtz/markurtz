// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Loads the art runtime on a page that shows art: the shared field, the subjects the page
 * shows and nothing else, then the motion and page-art scripts, in the order the runtime needs.
 * A visitor who asks for less motion gets none of it: each host's still image is the art.
 * The runtime is the approved mock's, kept as delivered; Vite bundles and hashes each file.
 *
 * @module
 */

/**
 * The runtime's scripts, each one chunk loaded on demand. Every file starts with `art-`, so its
 * chunk does too and the size budget can tell the art runtime apart.
 */
const RUNTIME = import.meta.glob("./*.js");

/** One script per subject, so a page loads only the subjects it shows. */
const SUBJECTS = import.meta.glob("./subj/*.js");

/** A subject's script. */
const subjectFile = (subject: string): string => `./subj/art-${subject}.js`;

import { reducedMotion } from "../dom";

/** The elements that name an art subject. */
const HOSTS = "[data-page-art]";

/**
 * The art subjects a page shows.
 *
 * @param root Where to look.
 * @returns Each subject once, in page order.
 */
export const artSubjects = (root: ParentNode): string[] => [
  ...new Set(
    [...root.querySelectorAll<HTMLElement>(HOSTS)]
      // Every host names one (the selector needs it).
      .map((el) => el.dataset["pageArt"] as string)
      .filter((k) => subjectFile(k) in SUBJECTS),
  ),
];

/**
 * The subjects a tab band says its section's other pages show, so they load with this page's own:
 * the runtime measures every subject once, when it loads, and knows no others.
 *
 * @param root Where to look.
 * @returns Each subject with a script.
 */
export const tabArt = (root: ParentNode): string[] =>
  [...root.querySelectorAll<HTMLElement>("[data-tab-art]")]
    // Every band names its subjects (the selector needs it).
    .flatMap((el) => (el.dataset["tabArt"] as string).split(" "))
    .filter((k) => subjectFile(k) in SUBJECTS);

/** The runtime, once loaded: its setup and the subjects it has measured. */
type ArtWindow = Window & {
  PageArt?: { init: () => void };
  SUBJ?: Record<string, string>;
};

/** Loads one runtime script. */
const load = async (file: string): Promise<void> => {
  await (RUNTIME[`./${file}`] as () => Promise<unknown>)();
};

/**
 * Loads the art runtime if the page shows art and the visitor has not asked for less motion; the
 * runtime starts itself once loaded. A page brought in later by a tab band has new hosts: the
 * runtime looks again, and a host whose subject it never measured keeps its still drawing.
 *
 * @param root Where to look for art.
 */
export const initArt = async (root: ParentNode = document): Promise<void> => {
  const subjects = [...new Set([...artSubjects(root), ...tabArt(root)])];
  if (subjects.length === 0 || reducedMotion()) return;
  const art = window as ArtWindow;
  if (art.PageArt) {
    const known = art.SUBJ ?? {};
    for (const el of root.querySelectorAll<HTMLElement>(HOSTS))
      if (!((el.dataset["pageArt"] as string) in known)) el.dataset["pageArtReady"] = "1";
    art.PageArt.init();
    return;
  }
  await load("art-field2.js");
  // artSubjects and tabArt keep only subjects with a script.
  await Promise.all(
    subjects.map(async (k) => (SUBJECTS[subjectFile(k)] as () => Promise<unknown>)()),
  );
  await load("art-motion.js");
  await load("art-page.js");
};
