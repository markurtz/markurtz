// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A new entry of every kind, made as + New makes it, starts as a draft the site builds around: the
// build passes, and no draft has a page, a card or a place in a list. It builds a copy of the whole
// site, so it runs with the e2e project.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { KINDS } from "@markurtz/content/kinds";
import { afterAll, describe, expect, test } from "vitest";
import { newEntry, newForm } from "../../src/site/life.ts";
import { siteToRun } from "../helpers/site.ts";

const BUILD_MS = 300_000;

/** Every kind whose entries each have a folder of their own, which + New makes. */
const ENTRY_KINDS = KINDS.filter((k) => k.folder.endsWith("/<slug>")).map((k) => k.name);

/** A value for a key New asks that is no choice: the words it needs, or plain words. */
const WRITTEN: Readonly<Record<string, unknown>> = {
  repo: "example/draft-repo",
  url: "https://example.com/draft",
  source: "Example",
  venue: "Example",
};

/** Every built page's words, by file, under a folder. */
const pagesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".html"))
    .map((f) => readFileSync(join(dir, f), "utf8"));

describe("a new draft of every kind", { tags: ["regression"] }, () => {
  const site = siteToRun();
  const content = join(site, "src/content");
  afterAll(() => rmSync(site, { recursive: true, force: true }));

  test(
    "leaves the build passing, with no page, card or list item for any draft",
    { timeout: BUILD_MS },
    () => {
      const made = ENTRY_KINDS.map((kind) => {
        const form = newForm(content, kind);
        const facts: Record<string, unknown> = { ...form.suggests };
        for (const key of form.asks) {
          if (facts[key] !== undefined) continue;
          const choice = form.choices[key];
          const first = choice?.values[0]?.value;
          facts[key] =
            choice !== undefined
              ? choice.many
                ? [first]
                : first
              : form.numbers.includes(key)
                ? 4
                : form.lists.includes(key)
                  ? ["Draft words"]
                  : (WRITTEN[key] ?? "Draft words");
        }
        const result = newEntry(content, { kind, title: `Draft ${kind} zz`, facts });
        expect({ kind, ...result }).toMatchObject({ kind, ok: true });
        return result.ok ? result.address : "";
      });
      // The site's own astro, with room for a long build's output and an end before the test's own.
      const built = spawnSync(join(site, "node_modules/.bin/astro"), ["build"], {
        cwd: site,
        encoding: "utf8",
        env: { ...process.env, NODE_ENV: "production" },
        maxBuffer: 20 * 1024 * 1024,
        timeout: BUILD_MS - 10_000,
      });
      expect({
        status: built.status,
        output:
          built.status === 0
            ? ""
            : [built.error?.message, built.stdout, built.stderr].filter(Boolean).join("\n"),
      }).toEqual({ status: 0, output: "" });
      const dist = join(site, "dist");
      // A card-only entry has no page of its own to leave out.
      const shown = made.filter(
        (address) => !address.includes("#") && existsSync(join(dist, address, "index.html")),
      );
      expect(shown).toEqual([]);
      const titles = ENTRY_KINDS.map((kind) => `Draft ${kind} zz`);
      for (const html of pagesIn(dist))
        expect(titles.filter((title) => html.includes(title))).toEqual([]);
    },
  );
});
