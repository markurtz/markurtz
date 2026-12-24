// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A page's Cooklang file, beside its page.yaml: a recipe's `recipe.cook` or a project's
 * `guide.cook`, as the panel reads and writes it. A write is over the version read, whole, and the
 * dev server redraws the page.
 *
 * @module
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { folderOf, kindAt } from "@markurtz/content/kinds";
import { parseDocument } from "yaml";
import { InputError } from "../shared/job.ts";
import { writeWhole } from "../shared/yaml.ts";
import { pageFolders, pathOf, StaleError, stampOf } from "./document.ts";

/** A page's Cooklang file, as the panel edits it. */
export interface CookFile {
  readonly address: string;
  /** Its path under the content folder. */
  readonly file: string;
  /** `recipe` or `guide`. */
  readonly which: "recipe" | "guide";
  /** Its words; empty for a file not written yet. */
  readonly text: string;
  readonly stamp: string;
}

/** The folder and Cooklang file of the page an address shows, if its kind has one. */
const cookOf = (
  content: string,
  address: string,
): { folder: string; which: "recipe" | "guide"; file: string } => {
  const path = pathOf(address);
  const folder = path === undefined ? undefined : folderOf(path, pageFolders(content));
  if (folder === undefined) throw new InputError(`${address} isn't a page`);
  const page = parseDocument(readFileSync(join(content, folder, "page.yaml"), "utf8")).toJS() as {
    facts?: Record<string, unknown>;
  } | null;
  const which = kindAt(folder, page?.facts ?? {})?.cook;
  if (!which) throw new InputError(`${address} has no Cooklang file`);
  return { folder, which, file: `${folder}/${which}.cook` };
};

/** The Cooklang file of the page an address shows. */
export const readCook = (content: string, address: string): CookFile => {
  const { which, file } = cookOf(content, address);
  const at = join(content, file);
  const text = existsSync(at) ? readFileSync(at, "utf8") : "";
  return { address, file, which, text, stamp: stampOf(text) };
};

/**
 * Writes the Cooklang file of the page an address shows, over the version read as `stamp`.
 *
 * @throws StaleError when the file changed since it was read.
 */
export const writeCook = (
  content: string,
  address: string,
  stamp: string,
  text: string,
): CookFile => {
  const { file, which } = cookOf(content, address);
  // The site reads a recipe's facts from the top: a recipe without them is refused, not written.
  if (which === "recipe" && text.trim() !== "") {
    const top = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text);
    // Nothing between the lines is no facts yet, which the site reads as none.
    const doc = top ? parseDocument(top[1] ?? "") : undefined;
    const facts: unknown = doc && !doc.errors.length ? (doc.toJS() ?? {}) : undefined;
    if (typeof facts !== "object" || facts === null || Array.isArray(facts))
      throw new InputError(
        `${file} needs its facts at the top, between --- lines, as the site reads them: nothing was written`,
      );
  }
  const at = join(content, file);
  const was = existsSync(at) ? readFileSync(at, "utf8") : "";
  if (stampOf(was) !== stamp) throw new StaleError(`${file} changed since the panel read it`);
  const now = text.endsWith("\n") || text === "" ? text : `${text}\n`;
  if (now !== was) writeWhole(at, now);
  return readCook(content, address);
};
