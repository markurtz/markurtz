// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Rewrites the profile blocks in README.md from the site's content: the introduction,
 * pinned software, the newest posts, the featured talks and the profiles. Only the text between
 * `<!-- >>> site:NAME -->` and `<!-- <<< site:NAME -->` changes; everything else is written by
 * hand. With `--check` it writes nothing and fails when a block is stale. `repo:format` runs it:
 * `node .mise/tasks/repo/lib/readme.ts [--check]`.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readContent, readLabels } from "../../../../apps/web/src/lib/content/files.ts";
import type { Content } from "../../../../apps/web/src/lib/content/load.ts";
import { unmark } from "../../../../apps/web/src/lib/held.ts";
import { GUIDE, repoGuide } from "./content-guide.ts";

/** The site's content, which the README's blocks and the content guide are written from. */
const CONTENT = "apps/web/src/content";

/** The README, relative to the repo. */
export const README = "README.md";
/** How many posts the README lists. */
export const POSTS = 5;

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

/** The body of each block, by name. */
export const blocks = (content: Content): Record<string, string> => {
  const software = content.software.filter((r) => r.pin);
  const posts = [...content.posts].toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, POSTS);
  const talks = content.talks.filter((t) => t.priority === 3).slice(0, 4);
  const site = content.site.url;
  const address = `${new URL(site).host}${new URL(site).pathname.replace(/\/$/, "")}`;
  return {
    intro: `${md(content.site.description)}\n\n**[${address}](${site})**`,
    software: [
      "| Project | What it does | Role |",
      "| :-- | :-- | :-- |",
      ...software.map(
        (r) =>
          `| [${md(r.name)}](https://github.com/${r.owner}/${r.name}) | ${md(r.desc)} | ${md(r.role)} |`,
      ),
    ].join("\n"),
    posts: posts
      .map(
        (p) =>
          `- ${p.date}: [${md(p.title)}](${p.hosted && p.slug ? new URL(`blog/${p.slug}/`, site).href : (p.url ?? site)})${p.source ? ` (${md(p.source)})` : ""}`,
      )
      .join("\n"),
    talks: talks
      .map(
        (t) =>
          `- [${md(t.title)}](${t.yt ? `https://www.youtube.com/watch?v=${t.yt}` : (t.event ?? new URL(t.slides ?? "", site).href)}), ${md(t.venue)}, ${t.year}`,
      )
      .join("\n"),
    profiles: [
      `[${address}](${site})`,
      ...content.site.profiles.map((p) => `[${md(p.name)}](${p.url})`),
    ].join(" · "),
  };
};

/**
 * Replaces each block's body in a README's text.
 *
 * @throws When a block's markers are missing.
 */
export const fill = (readme: string, bodies: Record<string, string>): string =>
  Object.entries(bodies).reduce((text, [name, body]) => {
    const re = new RegExp(`(<!-- >>> site:${name} -->\\n)[\\s\\S]*?(<!-- <<< site:${name} -->)`);
    if (!re.test(text)) throw new Error(`README.md has no site:${name} block`);
    return text.replace(re, (_m, open: string, close: string) => `${open}${body}\n${close}`);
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
    [GUIDE, readOr(join(root, GUIDE)), repoGuide(readLabels(join(root, CONTENT)), root)],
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
