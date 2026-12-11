// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Loads the art runtime (N-073) on a page that shows art: the shared field, the subjects the page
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

/** Loads one runtime script. */
const load = async (file: string): Promise<void> => {
  await (RUNTIME[`./${file}`] as () => Promise<unknown>)();
};

/**
 * Loads the art runtime if the page shows art and the visitor has not asked for less motion; the
 * runtime starts itself once loaded.
 *
 * @param root Where to look for art.
 */
export const initArt = async (root: ParentNode = document): Promise<void> => {
  const subjects = artSubjects(root);
  if (subjects.length === 0 || reducedMotion()) return;
  await load("art-field2.js");
  // artSubjects keeps only subjects with a script.
  await Promise.all(
    subjects.map(async (k) => (SUBJECTS[subjectFile(k)] as () => Promise<unknown>)()),
  );
  await load("art-motion.js");
  await load("art-page.js");
};
