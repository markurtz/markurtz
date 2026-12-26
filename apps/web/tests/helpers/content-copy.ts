// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A copy of the site's content folder a test may change, and the error a bad copy is refused with.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@markurtz/testing/fs";
import { ContentError } from "../../src/lib/content/problems";

/**
 * Copies src/content/ to a folder that goes when the test ends.
 *
 * @returns The copy's path.
 */
export const contentCopy = (): string => {
  const root = tempDir();
  // Relative to apps/web/, where the tests run.
  cpSync("src/content", root, { recursive: true });
  return root;
};

/**
 * A copy of the content folder with these folders' pages marked as drafts.
 *
 * @param folders Each page's folder, from the content folder.
 * @returns The copy's path.
 */
export const draftsCopy = (...folders: string[]): string => {
  const root = contentCopy();
  for (const folder of folders) {
    const file = join(root, folder, "page.yaml");
    writeFileSync(file, `draft: true\n${readFileSync(file, "utf8")}`);
  }
  return root;
};

/**
 * The ContentError a read throws; any other outcome fails the test.
 *
 * @param read The read expected to be refused.
 * @returns The error, for its message and file.
 */
export const errorOf = (read: () => unknown): ContentError => {
  try {
    read();
  } catch (error) {
    if (error instanceof ContentError) return error;
    throw error;
  }
  throw new Error("expected a ContentError");
};
