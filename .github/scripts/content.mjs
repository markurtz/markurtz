// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What counts as content: the site's words and records, and the photos it builds from. Content
 * goes live with no release (deploy.mjs builds the newest release's code with main's content); a
 * release is for everything else, the code, which includes the content's schema.
 *
 * @module
 */

/** The content folder, from the repository's root: the words and the media records. */
export const CONTENT_PATHS = ["apps/web/src/content"];

/** The Conventional Commit type of a change to content alone: `content: add the Antarctica album`. */
export const CONTENT_TYPE = "content";

/**
 * Whether a file, from the repository's root, is content.
 *
 * @param {string} file The file's path.
 */
export const isContent = (file) => CONTENT_PATHS.some((dir) => file.startsWith(`${dir}/`));

/**
 * Whether a change touches content and nothing else.
 *
 * @param {readonly string[]} files The changed files' paths.
 */
export const contentOnly = (files) => files.length > 0 && files.every(isContent);
