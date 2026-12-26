// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's own pages read from their page.yaml into the words their page code reads, and
// Toolkit's and the accessibility statement's documents from theirs.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { CONTENT_DIR } from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/load";
import { readSiteFile } from "../../../../src/lib/content/short";
import {
  accessibilityOf,
  copyOf,
  keptProse,
  ownLookups,
  type OwnPageName,
  readOwnPage,
  readOwnPages,
  toolkitOf,
} from "../../../../src/lib/content/static";

const site = readSiteFile(CONTENT_DIR);
const lookups = ownLookups(CONTENT_DIR, site);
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

/** A page's facts, as its page.yaml writes them, for a test that writes its body anew. */
const readOwnFacts = (folder: string): string => {
  const text = readFileSync(join(CONTENT_DIR, folder, "page.yaml"), "utf8");
  return /^facts:\n(?:  .*\n|\n)*/m.exec(text)?.[0] ?? "";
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

/** Home's page code, handed a page with this one row that no kind's checks have read. */
const unchecked = (block: { id: string; type: string; pick?: { path: string }[] }) => () =>
  copyOf(
    { name: "home", file: "x/page.yaml", page: { title: "T", sections: [], blocks: [block] } },
    site,
    lookups,
  );

describe("the site's own pages", { tags: ["sanity"] }, () => {
  test("every one reads and checks", () => {
    expect(readOwnPages(CONTENT_DIR, site).map((p) => p.name)).toContain("home");
  });

  test("Home: its rows in order, each section's ids from its title, picks by their kind", () => {
    const { data } = copy("home");
    expect(data.lede).toMatch(/^Efficient AI at Red Hat/);
    const sections = data.parts.filter((p) => p.row === "section");
    expect(sections[0]).toEqual({
      row: "section",
      id: "take-it-apart-make-it-better",
      title: "Take it apart. Make it better.",
    });
    expect(sections.map((p) => p.title)).toContain("Built in the open");
    const doors = data.parts.find((p) => p.row === "pages");
    expect(doors?.row === "pages" && doors.cards[1]).toMatchObject({
      name: "Lab",
      path: "lab/projects/",
      icon: "lab",
      art: "lab",
    });
    expect(data.parts).toContainEqual({
      row: "picks",
      kind: "software",
      keys: ["llm-compressor", "guidellm", "speculators"],
      more: ["professional/software/", "More software"],
    });
    // A post is picked by its folder and shown by its title.
    const posts = data.parts.find((p) => p.row === "picks" && p.kind === "post");
    expect(posts?.row === "picks" && posts.keys[0]).toMatch(/^Speculators:/);
  });

  test("a list row narrowed by where names the entries it keeps, and keeps limit", () => {
    const experience = copy("professional").data.parts.filter((p) => p.row === "list");
    expect(experience.map((p) => p.row === "list" && p.where)).toEqual([
      { school: false },
      { school: true },
    ]);
    const [jobs, schools] = experience.map((p) => (p.row === "list" ? (p.only ?? []) : []));
    expect(jobs).toContain("red-hat");
    expect(schools?.length).toBeGreaterThan(0);
    expect(jobs?.some((id) => schools?.includes(id))).toBe(false);
    const root = withPage(
      "",
      "title: Home\nbody:\n  - section: Posts\n  - cards: post\n    where: { list: explainers }\n    limit: 2\n",
    );
    const part = copyOf(readOwnPage(root, "home", readSiteFile(root)), site, lookups).data.parts[1];
    expect(part).toEqual({
      row: "list",
      kind: "post",
      where: { list: "explainers" },
      only: [],
      limit: 2,
    });
  });

  test("Home's portrait is its first cover, a picture in its own media; none until one is set", () => {
    expect(copy("home").data.cover).toBe("home/01");
    const root = withPage(
      "",
      "title: Home\ncovers: [2, 1]\nbody:\n  - section: Posts\n  - cards: post\n",
    );
    expect(copyOf(readOwnPage(root, "home", readSiteFile(root)), site, lookups).data.cover).toBe(
      "home/02",
    );
    const bare = withPage("", "title: Home\nbody:\n  - section: Posts\n  - cards: post\n");
    expect(
      copyOf(readOwnPage(bare, "home", readSiteFile(bare)), site, lookups).data,
    ).not.toHaveProperty("cover");
  });

  test("where takes a label, one of several, or a list a fact holds; posts go by their cards' keys", () => {
    const root = withPage(
      "",
      [
        "title: Home",
        "body:",
        "  - section: Posts",
        "  - cards: post",
        "    where: { section: [lab, studio] }",
        "    more: '[All](/blog)'",
        "  - section: Projects",
        "  - cards: project",
        "    where: { tags: furniture }",
        "",
      ].join("\n"),
    );
    const [, posts, , projects] = copyOf(
      readOwnPage(root, "home", readSiteFile(root)),
      site,
      lookups,
    ).data.parts;
    expect(posts?.row === "list" && posts.more).toEqual(["blog/", "All"]);
    const shown = posts?.row === "list" ? (posts.only ?? []) : [];
    expect(shown.length).toBeGreaterThan(0);
    // A post's card is named by its title.
    expect(shown.every((key) => !/^\d{4}-\d{2}-/.test(key))).toBe(true);
    expect(projects?.row === "list" && projects.only).toContain("queen-bed");
    expect(() => lookups.entries("nothing")).toThrow('no kind "nothing" with entries');
  });

  test("a lone link in a text row is a see-all link, inside the site or out", () => {
    const root = withPage(
      "",
      [
        "title: Home",
        "body:",
        "  - section: In",
        "  - cards: [/]",
        "  - text: '[In](/toolkit#photography)'",
        "  - section: Out",
        "  - cards: [/]",
        "  - text: '[Out](https://example.com)'",
        "",
      ].join("\n"),
    );
    const parts = copyOf(readOwnPage(root, "home", readSiteFile(root)), site, lookups).data.parts;
    expect(parts.flatMap((p) => (p.row === "text" ? [p.more] : []))).toEqual([
      ["toolkit/#photography", "In"],
      ["https://example.com", "Out"],
    ]);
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
    expect(copy("toolkit").data.meta).toBe("Updated {updated}");
  });

  test("Home names a picked or listed post by the key its cards go by: hosted by slug", () => {
    const hosted = "2023-03-2022-state-of-competitive-ml-the-downfall-of-tensorflow";
    const elsewhere = "2024-08-llm-compressor-is-here-faster-inference-with-vllm";
    const root = withPage(
      "",
      `title: Home\nbody:\n  - section: Words\n  - cards: [/blog/posts/${hosted}, /blog/posts/${elsewhere}]\n  - section: All\n  - cards: post\n    where: { section: professional }\n`,
    );
    const parts = copyOf(readOwnPage(root, "home", readSiteFile(root)), site, lookups).data.parts;
    const picks = parts.find((p) => p.row === "picks");
    expect(picks?.row === "picks" && picks.keys).toEqual([
      "2022-state-of-competitive-ml-the-downfall-of-tensorflow",
      "LLM Compressor is here: Faster inference with vLLM",
    ]);
    const list = parts.find((p) => p.row === "list");
    expect(list?.row === "list" && list.only).toContain(
      "2022-state-of-competitive-ml-the-downfall-of-tensorflow",
    );
  });

  test("a door to a page outside the menus is named by its key, and Home's door by its own", () => {
    const root = withPage("", "title: Home\nbody:\n  - section: Doors\n  - cards: [/privacy, /]\n");
    const read = readOwnPage(root, "home", readSiteFile(root));
    expect(copyOf(read, site, lookups).data.parts[1]).toEqual({
      row: "pages",
      cards: [
        { name: "Privacy", path: "privacy/", icon: "privacy", art: "privacy", desc: "Privacy" },
        { name: "Home", path: "", icon: "home", art: "home", desc: "Home" },
      ],
    });
  });

  test("a hand-picked card to an address that is no page of the site is refused", () => {
    // `/s` is the client Worker's, and a post's public address is not where its entry is kept.
    for (const address of ["/s", "/does-not-exist", "/blog/state-of-ml"]) {
      const root = withPage(
        "",
        `title: Home\nbody:\n  - section: Doors\n  - cards: [${address}, /]\n`,
      );
      expect(() => readOwnPage(root, "home", readSiteFile(root))).toThrow(
        /body: a hand-picked run of cards takes entries of one kind Home shows/,
      );
    }
  });

  test("a row the reader let through but no part draws still fails, naming the file", () => {
    // The reader refuses these first; copyOf holds the same line for a page read any other way.
    const read = readOwnPage(CONTENT_DIR, "home", site);
    const media = Object.assign({}, read.page, {
      blocks: [...read.page.blocks, { type: "media", files: [1] }],
    }) as unknown as typeof read.page;
    expect(() => copyOf(Object.assign({}, read, { page: media }), site, lookups)).toThrow(
      /a media row has no place on this page/,
    );
  });

  test.each([
    ["", "  - cards: [/lab/projects/queen-bed, /studio/albums/antarctica]", /entries of one kind/],
    ["about", "  - section: Hi\n  - cards: [/studio]", /a cards row has no place on this page/],
    ["about", "  - text: Words first.\n  - section: Hi", /first row is a section: its heading/],
    ["about", "  - section: Hi\n  - text: Words.", /draws find, each under a section with nothing/],
    ["accessibility", "  - section: The target", /draws target, testing, limitations, report/],
    ["", "  - media: [1]", /a media row has no place on this page/],
    [
      "",
      "  - section: Mixed\n  - cards: [/lab/recipes/biscuits]",
      /one kind Home shows: software, talks/,
    ],
    ["404", "  - section: Gone\n  - cards: [/]\n  - text: More words.", /a text row has no place/],
    [
      "link-expired",
      "  - section: Gone\n  - section: Another",
      /the section "Another" has no place/,
    ],
    [
      "accessibility",
      "  - section: A\n  - section: B\n  - section: C\n  - section: D\n  - section: Extra\n  - text: Words.",
      /a text row has no place/,
    ],
    [
      "accessibility",
      "  - section: A\n  - section: B\n  - section: C\n  - section: D\n  - section: Extra",
      /the section "Extra" has no place/,
    ],
  ])("%s with a row it can't show fails, naming the file", (folder, rows, message) => {
    const name = (folder || "home") as OwnPageName;
    const facts = folder === "accessibility" ? readOwnFacts(folder) : "";
    const root = withPage(folder, `title: A page\n${facts}body:\n${rows}\n`);
    const read = () => copyOf(readOwnPage(root, name, readSiteFile(root)), site, lookups);
    const error = errorOf(read);
    expect(error.file).toMatch(new RegExp(`${folder ? `${folder}/` : ""}page\\.yaml$`));
    expect(error.message).toMatch(message);
  });

  test("a filter group site.yaml doesn't have fails, naming the file", () => {
    const root = withPage(
      "professional/software",
      "title: Software\nbody:\n  - cards: software\n    filters: [hue]\n",
    );
    expect(errorOf(() => readOwnPage(root, "software", readSiteFile(root))).message).toMatch(
      /no software filter "hue" in site\.yaml/,
    );
  });

  test("its page code refuses a row it can't draw in a page read without its kind's checks", () => {
    expect(errorOf(unchecked({ id: "b", type: "media" })).message).toMatch(
      /x\/page\.yaml[\s\S]*body: a media row has no place on this page/,
    );
    expect(
      errorOf(unchecked({ id: "b", type: "cards", pick: [{ path: "/lab/recipes/biscuits" }] }))
        .message,
    ).toMatch(/no picks/);
  });

  test("a missing page.yaml, bad YAML and a missing post say which file", () => {
    const missing = withPage("about", "");
    rmSync(join(missing, "about", "page.yaml"));
    expect(errorOf(() => readOwnPage(missing, "about", site)).message).toMatch(
      /about\/page\.yaml[\s\S]*the page has no page\.yaml/,
    );
    const bad = withPage("about", "title: [\n");
    expect(errorOf(() => readOwnPage(bad, "about", site)).file).toMatch(/about\/page\.yaml$/);
    expect(errorOf(() => lookups.postKey("1999-01-nowhere")).message).toMatch(/no such post/);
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
    expect(statement.lede).toMatch(/^I want everyone to be able/);
    expect(statement.testing.length).toBeGreaterThan(0);
    expect(statement.reviewed).toBeTruthy();
  });
});

/** A copy of the content folder with these folders' pages marked as drafts. */
const withDrafts = (...folders: string[]): string => {
  const root = mkdtempSync(join(tmpdir(), "own-"));
  roots.push(root);
  cpSync(CONTENT_DIR, root, { recursive: true });
  for (const folder of folders) {
    const file = join(root, folder, "page.yaml");
    writeFileSync(file, `draft: true\n${readFileSync(file, "utf8")}`);
  }
  return root;
};
/** Home's hand-picked rows in a content folder, read as a build or, shown, the dev site. */
const picksOf = (root: string, shown?: boolean) =>
  copyOf(readOwnPage(root, "home", site), site, ownLookups(root, site, shown)).data.parts?.flatMap(
    (p) => (p.row === "picks" ? [[p.kind, p.keys] as const] : []),
  );

describe("draft picks", { tags: ["sanity"] }, () => {
  test("a build skips a pick that names a draft; the dev site keeps it", () => {
    const root = withDrafts(
      "professional/software/guidellm",
      "blog/posts/2024-08-llm-compressor-is-here-faster-inference-with-vllm",
    );
    const built = new Map(picksOf(root));
    expect(built.get("software")).toEqual(["llm-compressor", "speculators"]);
    expect(built.get("post")).toHaveLength(2);
    const shown = new Map(picksOf(root, true));
    expect(shown.get("software")).toEqual(["llm-compressor", "guidellm", "speculators"]);
    expect(shown.get("post")).toHaveLength(3);
  });

  test("a row whose every pick is a draft keeps its kind and shows none", () => {
    const root = withDrafts(
      "studio/albums/eclipse-cruise-2026",
      "studio/albums/antarctica",
      "studio/albums/egypt-2026",
    );
    expect(new Map(picksOf(root)).get("studio")).toEqual([]);
  });

  test("a list by rule leaves drafts out of what it narrows to, and keeps them where drafts show", () => {
    const root = withDrafts("professional/software/guidellm");
    const ids = (showDrafts: boolean): string[] =>
      ownLookups(root, site, showDrafts)
        .entries("software")
        .map((e) => e.id);
    expect(ids(false)).not.toContain("guidellm");
    expect(ids(true)).toContain("guidellm");
  });
});

/** A renderer that counts its calls. */
const render = (): { calls: number; run: () => Promise<{ html: string }> } => {
  const made = { calls: 0, run: async () => ({ html: `<p>${++made.calls}</p>` }) };
  return made;
};

describe("a page's prose, kept while the page is unchanged", { tags: ["sanity"] }, () => {
  test("a page with the same digest keeps its stored HTML and renders nothing", async () => {
    const made = render();
    const kept = { digest: "abc", rendered: { html: "<p>kept</p>" } };
    expect(await keptProse(kept, "abc", made.run)).toBe(kept.rendered);
    expect(made.calls).toBe(0);
  });

  test.each([
    ["a changed page", { digest: "abc", rendered: { html: "<p>old</p>" } }],
    ["a page the store holds without prose", { digest: "new" }],
    ["a new page", undefined],
  ])("%s is rendered", async (_name, kept) => {
    const made = render();
    expect(await keptProse(kept, "new", made.run)).toEqual({ html: "<p>1</p>" });
    expect(made.calls).toBe(1);
  });
});
