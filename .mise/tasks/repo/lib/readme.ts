// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Rewrites the profile blocks in README.md from the site's content: the introduction and the
 * pinned software's names. Only the text between `<!-- >>> site:NAME -->` and
 * `<!-- <<< site:NAME -->` changes; everything else is written by hand. A block may sit on lines of
 * its own or inside a sentence. With `--check` it writes nothing and fails when a block is stale. `repo:format` runs it:
 * `node .mise/tasks/repo/lib/readme.ts [--check]`.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readContent } from "../../../../apps/web/src/lib/content/files.ts";
import { readSiteFile } from "../../../../apps/web/src/lib/content/short.ts";
import type { Content } from "../../../../apps/web/src/lib/content/load.ts";
import { repoName } from "../../../../apps/web/src/lib/entries.ts";
import { unmark } from "../../../../apps/web/src/lib/held.ts";
import { GUIDE, repoGuide } from "./content-guide.ts";

/** The site's content, which the README's blocks and the content guide are written from. */
const CONTENT = "apps/web/src/content";

/** The README, relative to the repo. */
export const README = "README.md";

/** A file's text, or nothing when it doesn't exist yet. */
export const readOr = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** Markdown with the held marks and bold markers removed, and pipes escaped. */
export const md = (text: string): string => unmark(text).replace(/\*\*/g, "").replace(/\|/g, "\\|");

/** Names joined as a sentence lists them: "a", "a and b", "a, b and c". */
export const and = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * The body of each block, by name.
 *
 * @throws When no software is pinned, since the README's sentence names it.
 */
export const blocks = (content: Content): Record<string, string> => {
  const pinned = content.software.filter((r) => r.pin);
  if (pinned.length === 0)
    throw new Error("README.md names the pinned software, and none is pinned");
  return {
    intro: md(content.site.description),
    featured: and(
      pinned.map((r) => {
        const { owner, name } = repoName(r);
        return `[${md(name)}](https://github.com/${owner}/${name})`;
      }),
    ),
  };
};

/**
 * Replaces each block's body in a README's text, keeping whether it sits on lines of its own.
 *
 * @throws When a block's markers are missing.
 */
export const fill = (readme: string, bodies: Record<string, string>): string =>
  Object.entries(bodies).reduce((text, [name, body]) => {
    const re = new RegExp(
      `(<!-- >>> site:${name} -->)(\\n?)[\\s\\S]*?(\\n?)(<!-- <<< site:${name} -->)`,
    );
    if (!re.test(text)) throw new Error(`README.md has no site:${name} block`);
    return text.replace(re, (_m, open: string, a: string, b: string, close: string) => {
      const nl = a || b ? "\n" : "";
      return `${open}${nl}${body}${nl}${close}`;
    });
  }, readme);

/**
 * Writes or checks the README's blocks and the content guide (`apps/web/src/content/README.md`). Returns the
 * exit code.
 */
export const main = (check: boolean, root = "."): number => {
  const content = readContent(join(root, CONTENT));
  const current = readFileSync(join(root, README), "utf8");
  const outputs: [string, string, string][] = [
    [README, current, fill(current, blocks(content))],
    [GUIDE, readOr(join(root, GUIDE)), repoGuide(readSiteFile(join(root, CONTENT)), root)],
  ];
  let status = 0;
  for (const [file, before, next] of outputs) {
    if (check) {
      if (next === before) continue;
      console.error(`${file} is out of date with ${CONTENT}/: run \`mise run format\`.`);
      status = 1;
    } else {
      if (next !== before) writeFileSync(join(root, file), next);
      console.log(next === before ? `${file} is current` : `Wrote ${file}`);
    }
  }
  return status;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.includes("--check"));
