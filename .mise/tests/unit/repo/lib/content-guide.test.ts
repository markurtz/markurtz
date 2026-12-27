// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// src/content/README.md is written from the kind registry and site.yaml: every kind's
// folder, the page document's keys, the body rows, every kind's facts with their kind in words and
// what they mean from the registry's comments, and the settings.
import { describe, expect, test } from "vitest";
import { repoGuide } from "../../../../tasks/repo/lib/content-guide";
import { readSiteFile } from "../../../../../apps/web/src/lib/content/short";
import { KINDS } from "../../../../../packages/content/src/kinds";
import { LAYOUTS } from "../../../../../packages/content/src/schema";
import { PAGE_KEYS, ROW_WORDS, SHARED_KEYS } from "../../../../../packages/content/src/short";
import { repoFile, tempDir } from "@markurtz/testing/fs";

/** The site's settings, read from the root. */
const SITE = readSiteFile("apps/web/src/content");

/** What the guide's table row of this name says in its last column. */
const meaningOf = (guide: string, name: string): string | undefined =>
  guide
    .split("\n")
    .find((line) => line.startsWith(`| \`${name}\` |`))
    ?.split(/(?<!\\) \| ?/)
    .at(-2);

const REGISTRY = `
const own = (name, folder, facts) => kind({ name, folder, facts });
export const KINDS = [
  own("toolkit", "toolkit", () => ({
    /** When it was checked. */
    updated: text,
  })),
  kind({
    name: "talk",
    facts: () => ({
      /** Where it was given. */
      venue: text,
      plain: text,
      /** Its first run. */
      "first ran": text,
    }),
  }),
  kind({ name: other, facts: () => ({ /** Lost. */ lost: text }) }),
  kind(made()),
  other({ /** Nobody's. */ stray: text }),
];
`;

describe("the guide's words on the shared keys", { tags: ["sanity"] }, () => {
  test("top names the words page.yaml takes for it, and no other", () => {
    const named = [...(meaningOf(repoGuide(SITE), "top") ?? "").matchAll(/`([a-z]+)`/g)].map(
      (m) => m[1],
    );
    expect(named.toSorted()).toEqual([...LAYOUTS].toSorted());
  });
});

/** A kind's folder as its row in the guide starts. */
const rowFolder = (k: (typeof KINDS)[number]): string =>
  k.folder
    ? `${k.folder.replace(/^blog\/posts\/<slug>/, "blog/posts/<yyyy-mm>-<slug>")}/page.yaml`
    : "page.yaml";

/** The guide written from a registry with this source text, in place of the repo's own. */
const guideFrom = (registry: string): string =>
  repoGuide(
    SITE,
    tempDir({ "packages/content/src/kinds.ts": registry }),
    repoFile("apps/web/src/content/README.md"),
  );

describe("the key comments", { tags: ["sanity"] }, () => {
  test("each key's comment is read from the kind it's defined in, by kind() or own()", () => {
    const guide = guideFrom(REGISTRY);
    expect(guide).toContain("| `updated` | yes | text | When it was checked. |");
    expect(guide).toContain("Where it was given.");
    // A key with no comment, a kind with no plain name, and a call that names no kind give none.
    for (const lost of ["Lost.", "Nobody's.", "Its first run."]) expect(guide).not.toContain(lost);
  });

  test("the real registry's comments are in the checked-in guide", () => {
    const guide = repoGuide(SITE);
    expect(guide).toMatch(/\| `repo` \| no \| [^|]+ \| [^|]*owner\/name/);
    expect(guide).toContain("The report button's words. |");
  });
});

describe("the guide", { tags: ["sanity"] }, () => {
  const guide = repoGuide(SITE);

  test("is the checked-in apps/web/src/content/README.md", () => {
    expect(guide).toBe(repoFile("apps/web/src/content/README.md"));
  });

  test("has a folder row for Home and every kind of entry, and names every page of its own", () => {
    const folders = KINDS.filter((k) => k.folder.endsWith("<slug>") || k.name === "home");
    for (const k of folders) {
      const row = guide
        .split("\n")
        .find((line) => line.startsWith(`| \`src/content/${rowFolder(k)}`));
      expect([k.name, row?.split(" | ").at(-1)]).toEqual([
        k.name,
        expect.stringMatching(/^\w.+ \|$/),
      ]);
    }
    for (const k of KINDS.filter((kind) => !folders.includes(kind)))
      expect(guide).toContain(`\`${k.folder}\``);
    expect(guide).toContain("| `src/content/page.yaml` | `/` | `media.yaml` |");
    expect(guide).toContain(
      "| `src/content/blog/posts/<yyyy-mm>-<slug>/page.yaml` | `/blog/<slug>` | `media.yaml` |",
    );
    expect(guide).toContain(
      "| `src/content/lab/recipes/<slug>/page.yaml` | `/lab/recipes/<slug>` | `recipe.cook`, `media.yaml` |",
    );
    expect(guide).toContain(
      "| `src/content/professional/software/<slug>/page.yaml` | its card, which opens as details | nothing else |",
    );
  });

  test("explains every key of a page document and every body row", () => {
    const keys = guide.slice(guide.indexOf("| Key | What it is |"));
    for (const key of [...SHARED_KEYS, ...PAGE_KEYS])
      expect([key, meaningOf(keys, key)]).toEqual([key, expect.stringMatching(/\w/)]);
    const rows = guide.slice(guide.indexOf("| Row | Its other keys |"));
    for (const word of ROW_WORDS)
      expect([word, meaningOf(rows, word)]).toEqual([word, expect.stringMatching(/\w/)]);
    const listed = [...rows.slice(0, rows.indexOf("\n\n")).matchAll(/^\| `(\w+)` \|/gm)];
    expect(listed.map((m) => m[1])).toEqual([...ROW_WORDS]);
    expect(guide).toContain("| `cards` | `more`, `filters`, `where`, `limit` |");
  });

  test("gives every key of every kind a meaning, and says what each takes in words", () => {
    const facts = guide.slice(guide.indexOf("## Facts by kind"), guide.indexOf("## Settings"));
    for (const k of KINDS.filter((kind) => kind.folder.endsWith("<slug>")))
      expect(facts).toContain(`\n### ${k.name}\n`);
    for (const row of facts.split("\n").filter((line) => /^\| `[^`]+` \| (?:yes|no) \|/.test(line)))
      expect(row).not.toMatch(/\|\s*\|$/);
    expect(facts).not.toContain("any value");
    expect(facts).toContain(
      "| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known |",
    );
    expect(facts).toContain("| `repo` | no | a GitHub repository, such as vllm-project/guidellm |");
    expect(facts).toContain("a list of a page's address, such as /professional/software/guidellm");
    expect(facts).toContain("| `kind` | yes | one of the software.kind labels |");
    const post = facts.slice(facts.indexOf("### post"), facts.indexOf("### external"));
    expect(post).not.toContain("| `until` |");
  });

  test("lists every label list, with empty lists marked, and every filter group", () => {
    expect(guide).toContain("| `software.kind` | library, tool, app, models |");
    expect(guide).toContain("| `recipes.group` | chicken (Chicken),");
    expect(guide).toContain("| `media.who` | none yet |");
    expect(guide).toContain("| `software` | `role` | Built at | from the entries |");
    expect(guide).toContain("| `album` | `region` | Region | Polar, Europe,");
    expect(guide).toContain("must update the filter values that use it");
  });

  test("explains both held marks and where the site's own pictures are", () => {
    expect(guide).toContain("| `⟦text⟧` |");
    expect(guide).toContain("| `[confirm what]` |");
    expect(guide).toContain("The site's own pictures, such as the portrait, are Home's");
    expect(guide).not.toContain("photos.yaml");
  });

  test("works from sources with no comments at all", () => {
    const bare = guideFrom("");
    expect(bare).toContain(
      "| `stars` | no | a whole number | Its GitHub stars, saved for builds that don't fetch them. |",
    );
    expect(bare).toContain("| `updated` | yes | text |  |");
  });

  test("walks through the common changes, in the files they're made in", () => {
    for (const heading of [
      "## Walkthroughs",
      "### Write a hosted post",
      "### Add a Lab project",
      "### Add a recipe",
      "### Add a guide to a project",
      "### Lay out a page",
      "### Refresh the saved numbers",
    ])
      expect(guide).toContain(`\n${heading}\n`);
    for (const words of [
      "src/content/blog/posts/_example/",
      "src/content/lab/projects/<slug>/page.yaml",
      "`## The plans`",
      "src/content/lab/recipes/<slug>/",
      "packages/content/README.md",
      "`recipes.group`",
      "src/site.config.ts",
      "src/content/professional/research/",
    ])
      expect(guide).toContain(words);
    for (const gone of ["body.md", "labels.yaml", "toolkit.yaml", "pages/en", "workshop"])
      expect(guide.toLowerCase()).not.toContain(gone);
  });
});
