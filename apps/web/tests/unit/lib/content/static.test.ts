// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's own pages read from their page.yaml into the words their page code reads, and
// Toolkit's and the accessibility statement's documents from theirs.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { CONTENT_DIR } from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/load";
import { PAGE_DIRS } from "../../../../src/lib/content/pages";
import { readSiteFile } from "../../../../src/lib/content/short";
import {
  accessibilityOf,
  copyOf,
  postTitles,
  readOwnPage,
  readOwnPages,
  toolkitOf,
  type OwnPageName,
} from "../../../../src/lib/content/static";

const site = readSiteFile(CONTENT_DIR);
const lookups = { postTitle: postTitles(CONTENT_DIR, PAGE_DIRS.posts) };
const copy = (name: OwnPageName) => copyOf(readOwnPage(CONTENT_DIR, name, site), site, lookups);

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A copy of the content folder with one page's page.yaml written anew. */
const withPage = (folder: string, text: string): string => {
  const root = mkdtempSync(join(tmpdir(), "own-"));
  roots.push(root);
  cpSync(CONTENT_DIR, root, { recursive: true });
  writeFileSync(join(root, folder, "page.yaml"), text);
  return root;
};

/** The ContentError a read throws. */
const errorOf = (read: () => unknown): ContentError => {
  try {
    read();
  } catch (error) {
    if (error instanceof ContentError) return error;
    throw error;
  }
  throw new Error("expected a ContentError");
};

describe("the site's own pages", { tags: ["sanity"] }, () => {
  test("every one reads and checks", () => {
    expect(readOwnPages(CONTENT_DIR, site).map((p) => p.name)).toContain("home");
  });

  test("Home: its sections, intros, see-all words, doors and picks", () => {
    const { data } = copy("home");
    expect(data.lede).toMatch(/^Efficient AI at Red Hat/);
    expect(data.sections?.["built"]).toEqual({
      title: "Built in the open",
      intro: "Projects I created, from research libraries to everyday developer tools.",
      more: "More software",
    });
    expect(data.cards?.[1]).toMatchObject({
      name: "Lab",
      path: "lab/projects/",
      icon: "lab",
      art: "lab",
    });
    expect(data.picks?.["built"]).toEqual(["llm-compressor", "guidellm", "speculators"]);
    // A post is picked by its folder and shown by its title.
    expect(data.picks?.["bench"]?.[0]).toMatch(/^Speculators:/);
  });

  test("a list page: its filter groups from site.yaml, its fixed words from the interface", () => {
    const { data } = copy("software");
    expect(data.strings).toMatchObject({
      noun: "projects",
      "filter-role": "Built at",
      "chip-role": "Built at {value}",
      "filter-kind": "Kind",
    });
    expect(data.rows?.["filters"]).toContainEqual(["kind", "library", "Libraries"]);
    expect(data.rows?.["filters"]).toContainEqual(["lang", "Python", "Python"]);
    expect(copy("recipes").data.strings).toMatchObject({ main: "Mains", chicken: "Chicken" });
    expect(copy("blog").data.rows?.["feeds"]?.[0]).toEqual(["RSS", "blog/feed.xml"]);
  });

  test("a plain page: its heading, its own sections and its prose", () => {
    const about = copy("about");
    expect(about.data.strings?.["heading"]).toBe("Hi, I'm Mark.");
    expect(about.data.sections?.["find"]?.title).toBe("Find me elsewhere");
    expect(about.body).toMatch(/^I work in AI/);
    const terms = copy("client-terms");
    expect(terms.body).toMatch(/^## You can\n\n- \*\*Keep them/);
    expect(copy("404").data.rows?.["links"]).toEqual([
      ["Home", ""],
      ["Professional", "professional/"],
      ["Lab", "lab/projects/"],
      ["Studio", "studio/"],
    ]);
    expect(copy("privacy").data.rows?.["head"]).toEqual([["What", "Why", "How long"]]);
    expect(copy("studio").data.sections?.["kit"]?.more).toBe("See my toolkit");
    expect(copy("toolkit").data.meta).toBe("Updated {updated}");
  });

  test("a door to a page outside the menus is named by its key, and one with no words has none", () => {
    const root = withPage(
      "",
      "title: Home\nbody:\n  - section: Doors\n    id: doors\n  - cards: [/s]\n",
    );
    const read = readOwnPage(root, "home", readSiteFile(root));
    expect(copyOf(read, site, lookups).data.cards).toEqual([
      { name: "nav.s", path: "s/", icon: "s", art: "s", desc: "" },
    ]);
  });

  test("hand-picked cards outside the page's own sections fail, naming the file", () => {
    const root = withPage("about", "title: About\nbody:\n  - cards: [/studio]\n");
    const read = readOwnPage(root, "about", readSiteFile(root));
    expect(errorOf(() => copyOf(read, site, lookups)).message).toMatch(
      /about\/page\.yaml[\s\S]*hand-picked cards here go under one of the page's own sections/,
    );
  });

  test("a filter group site.yaml doesn't have fails, naming the file", () => {
    const root = withPage(
      "professional/software",
      "title: Software\nbody:\n  - cards: software\n    filters: [colour]\n",
    );
    const read = readOwnPage(root, "software", readSiteFile(root));
    expect(errorOf(() => copyOf(read, site, lookups)).message).toMatch(
      /no software filter "colour" in site\.yaml/,
    );
  });

  test("a missing page.yaml, bad YAML and a missing post say which file", () => {
    const missing = withPage("about", "");
    rmSync(join(missing, "about", "page.yaml"));
    expect(errorOf(() => readOwnPage(missing, "about", site)).message).toMatch(
      /about\/page\.yaml[\s\S]*the page has no page\.yaml/,
    );
    const bad = withPage("about", "title: [\n");
    expect(errorOf(() => readOwnPage(bad, "about", site)).file).toMatch(/about\/page\.yaml$/);
    expect(errorOf(() => lookups.postTitle("1999-01-nowhere")).message).toMatch(/no such post/);
  });
});

describe("Toolkit and the accessibility statement", { tags: ["sanity"] }, () => {
  test("Toolkit's gear rows are its kinds of gear, past gear last", () => {
    const toolkit = toolkitOf(readOwnPage(CONTENT_DIR, "toolkit", site));
    const photography = toolkit.sections[0];
    expect(photography?.id).toBe("photography");
    const cameras = photography?.cards[0];
    expect(cameras?.id).toBe("cameras");
    expect(cameras?.groups.at(-1)).toMatchObject({ name: "Past gear", past: true });
    expect(toolkit.sections.flatMap((s) => s.cards).find((c) => c.hidden)?.name).toBe("Kitchen");
  });

  test("a gear row's own id is its link; one without takes its name's", () => {
    const root = withPage(
      "toolkit",
      [
        "title: Toolkit",
        "facts:",
        "  updated: Today",
        "body:",
        "  - section: Shop",
        "  - gear: Hand tools",
        "    id: hands",
        "    summary: Small ones.",
        "    groups:",
        "      Saws: [Pull saw]",
        "  - gear: Électronique",
        "    summary: Small ones.",
        "    groups:",
        "      Irons: [Pinecil]",
        "",
      ].join("\n"),
    );
    const toolkit = toolkitOf(readOwnPage(root, "toolkit", readSiteFile(root)));
    expect(toolkit.sections[0]?.cards.map((c) => c.id)).toEqual(["hands", "electronique"]);
    expect(toolkit.sections[0]?.cards[0]?.groups).toEqual([
      { name: "Saws", items: [{ name: "Pull saw" }] },
    ]);
  });

  test("the accessibility statement's words are its page's summary and facts", () => {
    const statement = accessibilityOf(readOwnPage(CONTENT_DIR, "accessibility", site));
    expect(statement.lede).toMatch(/^Everyone should be able/);
    expect(statement.testing.length).toBeGreaterThan(0);
    expect(statement.reviewed).toBeTruthy();
  });
});
