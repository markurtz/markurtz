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
      .map((el) => el.dataset["pageArt"] as string),
  ),
];

/**
 * The subjects a tab band says its section's other pages show, so they load with this page's own:
 * the runtime measures every subject once, when it loads, and knows no others.
 *
 * @param root Where to look.
 * @returns Each subject named.
 */
export const tabArt = (root: ParentNode): string[] =>
  [...root.querySelectorAll<HTMLElement>("[data-tab-art]")]
    // Every band names its subjects (the selector needs it).
    .flatMap((el) => (el.dataset["tabArt"] as string).split(" "));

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
 * Shows each host's still drawing where the runtime won't draw: a host it never marked as its own
 * is marked ready, which lets its still show.
 */
const showStills = (hosts: Iterable<HTMLElement>): void => {
  for (const el of hosts) el.dataset["pageArtReady"] ??= "1";
};

/**
 * Each page's turn at the runtime, one after another: a page brought in while it loads waits, and
 * after a load that fails, only the next page in line tries again.
 */
let queue: Promise<unknown> = Promise.resolve();

/** Loads the runtime for the given subjects; it starts itself once its last script has run. */
const loadRuntime = async (hosts: HTMLElement[], subjects: string[]): Promise<void> => {
  const { withScript, loadSubjects } = await import("./art-subjects");
  const drawn = withScript(subjects);
  if (drawn.length === 0) {
    showStills(hosts);
    return;
  }
  await load("art-field2.js");
  await loadSubjects(drawn);
  await load("art-motion.js");
  await load("art-page.js");
};

/** Starts the runtime on a page: loads it the first time, else has it look again. */
const startArt = async (
  root: ParentNode,
  hosts: HTMLElement[],
  subjects: string[],
): Promise<void> => {
  const art = window as ArtWindow;
  if (art.PageArt) {
    const known = art.SUBJ ?? {};
    for (const el of root.querySelectorAll<HTMLElement>(HOSTS))
      if (!((el.dataset["pageArt"] as string) in known)) el.dataset["pageArtReady"] = "1";
    art.PageArt.init();
    return;
  }
  try {
    await loadRuntime(hosts, subjects);
  } catch (error) {
    showStills(hosts);
    throw error;
  }
};

/**
 * Loads the art runtime if the page shows art and the visitor has not asked for less motion; the
 * runtime starts itself once loaded. A page brought in later by a tab band has new hosts: the
 * runtime looks again, once it has loaded if it is still loading, and a host whose subject it never
 * measured keeps its still drawing. A load that fails leaves every host its still, not a blank.
 *
 * @param root Where to look for art.
 */
export const initArt = async (root: ParentNode = document): Promise<void> => {
  const subjects = [...new Set([...artSubjects(root), ...tabArt(root)])];
  if (subjects.length === 0 || reducedMotion()) return;
  // This page's own hosts: a tab may bring in another page while the runtime loads.
  const hosts = [...root.querySelectorAll<HTMLElement>(HOSTS)];
  const turn = queue.then(async () => startArt(root, hosts, subjects));
  queue = turn.catch(() => undefined);
  await turn;
};
