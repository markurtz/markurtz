// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The subjects' scripts, one chunk each. This table of them is a chunk of its own, loaded only on
 * a page with art, so the list of every drawing stays out of the script every page loads.
 *
 * @module
 */

/** One script per subject, so a page loads only the subjects it shows. */
const SUBJECTS = import.meta.glob("./subj/*.js");

/** A subject's script. */
const subjectFile = (subject: string): string => `./subj/art-${subject}.js`;

/**
 * The subjects that have a script, in the order given.
 *
 * @param subjects The subjects a page names.
 */
export const withScript = (subjects: readonly string[]): string[] =>
  subjects.filter((k) => subjectFile(k) in SUBJECTS);

/**
 * Loads each subject's script.
 *
 * @param subjects Subjects that have a script (see {@link withScript}).
 */
export const loadSubjects = async (subjects: readonly string[]): Promise<void> => {
  await Promise.all(
    subjects.map(async (k) => (SUBJECTS[subjectFile(k)] as () => Promise<unknown>)()),
  );
};
