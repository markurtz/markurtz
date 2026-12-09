// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Rewrites the profile blocks in README.md from the site's content (N-146): the introduction,
 * pinned software, the newest posts, the featured talks and the profiles. Only the text between
 * `<!-- >>> site:NAME -->` and `<!-- <<< site:NAME -->` changes; everything else is written by
 * hand. With `--check` it writes nothing and fails when a block is stale. `repo:format` runs it:
 * `node .config/mise/tasks/repo/lib/readme.ts [--check]`.
 *
 * @module
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadContent, type Content } from "../../../../../src/lib/content/load.ts";
import { unmark } from "../../../../../src/lib/held.ts";

/** The README, relative to the repo. */
const README = "README.md";
/** How many posts the README lists. */
const POSTS = 5;

/** Markdown with the held marks and bold markers removed, and pipes escaped. */
const md = (text: string): string => unmark(text).replace(/\*\*/g, "").replace(/\|/g, "\\|");

/** The body of each block, by name. */
const blocks = (content: Content): Record<string, string> => {
  const software = content.software.filter((r) => r.pin);
  const posts = [...content.posts].toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, POSTS);
  const talks = content.talks.filter((t) => t.featured || t.tier === 1).slice(0, 4);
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
          `- [${md(t.title)}](https://www.youtube.com/watch?v=${t.yt}), ${md(t.venue)}, ${t.year}`,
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
const fill = (readme: string, bodies: Record<string, string>): string =>
  Object.entries(bodies).reduce((text, [name, body]) => {
    const re = new RegExp(`(<!-- >>> site:${name} -->\\n)[\\s\\S]*?(<!-- <<< site:${name} -->)`);
    if (!re.test(text)) throw new Error(`README.md has no site:${name} block`);
    return text.replace(re, (_m, open: string, close: string) => `${open}${body}\n${close}`);
  }, readme);

/** Every content file, read from disk and checked. */
const readContent = (): Content =>
  loadContent((name) => readFileSync(join("content", `${name}.yaml`), "utf8"));

/** Writes or checks the README. Returns the exit code. */
const main = (check: boolean): number => {
  const current = readFileSync(README, "utf8");
  const next = fill(current, blocks(readContent()));
  if (check) {
    if (next === current) return 0;
    console.error(`${README} is out of date with content/: run \`mise run format\`.`);
    return 1;
  }
  if (next !== current) writeFileSync(README, next);
  console.log(next === current ? `${README} is current` : `Wrote ${README}`);
  return 0;
};

process.exitCode = main(process.argv.includes("--check"));
