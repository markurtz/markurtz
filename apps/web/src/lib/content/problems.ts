// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How a mistake in the content is told: the file it is in and one line per problem.
 *
 * @module
 */

/** Where the items' media records are, for error messages. */
export const MEDIA_RECORDS = "src/content/";

/** Content that does not hold together. The message names the file and the record. */
export class ContentError extends Error {
  /** The file or folder, such as `src/content/software/`. */
  readonly file: string;
  /** One line per problem. */
  readonly issues: readonly string[];

  /** @param file The file. @param issues One line per problem. */
  constructor(file: string, issues: readonly string[]) {
    super(`${file} is not valid:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "ContentError";
    this.file = file;
    this.issues = issues;
  }
}

/**
 * Takes the problems found as the content is put together, in place of throwing the first: the dev server's way.
 *
 * @param error The problem, its file and its lines.
 * @param collection The collection its lines name entries of, when they do.
 */
export type Report = (error: ContentError, collection?: string) => void;
