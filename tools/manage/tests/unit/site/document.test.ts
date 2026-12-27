// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page the site shows, as the panel lists it, and edits written into its page.yaml at once.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { readPage, rowOf, StaleError, writePage } from "../../../src/site/document.ts";
import {
  pageFileOf,
  pageFolders,
  pagesIn,
  pathOf,
  shownAt,
  picturesIn,
  pictureKeysIn,
  shownFilesIn,
  siteIn,
  stampOf,
} from "../../../src/site/files.ts";
import { InputError } from "../../../src/shared/job.ts";
import { formatYaml } from "../../../src/shared/yaml.ts";
import { scratch } from "../../helpers/media.ts";
import { tick, untick } from "../../helpers/sync.ts";
import { tempFolder } from "../../helpers/temp.ts";

/** A content folder holding these files, by path. */
const content = (files: Record<string, string>): string => {
  const dir = scratch();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

const ALBUM = `# The trip, by hand.
title: The Drake
summary: Rough seas. # a note
date: 2024-12-23
tags: [photo, travel]
body:
  - text: |
      Forty-foot swells.

      The second night was calm.
  - section: The Drake Passage
    from: 2024-12-24
  - section: Port Lockroy
    id: neko
  - media: [1, 2, 3]
  - cards: software
  - cards: [/a, /b]
  - note: "# Take the patch"
  - cook: guide
  - place: page
  - gear: Cameras
  - plain words
  - unknown: 1
`;

describe("a page as the panel lists it", { tags: ["smoke"] }, () => {
  test("the settings are read once while their words stay, and again once they change", () => {
    const dir = content({ "site.yaml": "labels:\n  orgs: [a]\n" });
    const first = siteIn(dir);
    expect(siteIn(dir)).toBe(first);
    writeFileSync(join(dir, "site.yaml"), "labels:\n  orgs: [a, b]\n");
    expect(siteIn(dir).labels.get("orgs")?.values).toEqual(["a", "b"]);
    // Another content folder's settings are its own.
    expect(siteIn(content({ "site.yaml": "labels: {}\n" })).labels.get("orgs")).toBeUndefined();
  });

  test("is Details, Facts, each body row in order, then Pictures", () => {
    const dir = content({
      "studio/albums/drake/page.yaml": ALBUM,
      "studio/albums/drake/media.yaml": "files:\n  - n: 1\n  - n: 2\n",
    });
    const page = readPage(dir, "/studio/albums/drake/");
    expect(page).toMatchObject({
      address: "/studio/albums/drake/",
      folder: "studio/albums/drake",
      file: "studio/albums/drake/page.yaml",
      stamp: stampOf(ALBUM),
      title: "The Drake",
      summary: "Rough seas.",
    });
    expect(page.file && page.rows).toEqual([
      { id: "details", kind: "details", text: "The Drake" },
      // A page with pictures opens with Layout and cover: its kind's layout unless it names one.
      { id: "top", kind: "top", text: "behind", covers: [] },
      { id: "facts", kind: "facts", text: "" },
      { id: "body.0", kind: "text", text: "Forty-foot swells." },
      { id: "body.1", kind: "section", text: "The Drake Passage", anchor: "the-drake-passage" },
      { id: "body.2", kind: "section", text: "Port Lockroy", anchor: "neko" },
      ...[
        { id: "body.3", kind: "media", text: "", count: 3 },
        { id: "body.4", kind: "cards", text: "software" },
        { id: "body.5", kind: "cards", text: "", count: 2 },
        { id: "body.6", kind: "note", text: "Take the patch" },
        { id: "body.7", kind: "cook", text: "guide" },
        { id: "body.8", kind: "place", text: "page" },
        { id: "body.9", kind: "gear", text: "Cameras" },
        // Each row after a section sits under it, and shows as it on the site.
      ].map((r) => Object.assign(r, { under: "body.2", anchor: "neko" })),
      { id: "pictures", kind: "pictures", text: "", count: 2, covers: [] },
    ]);
  });

  test("Pictures counts the ticked pictures once any are ticked here, else the site's", () => {
    const dir = content({
      "studio/albums/drake/page.yaml": ALBUM,
      "studio/albums/drake/media.yaml": "files:\n  - n: 1\n  - n: 2\n",
    });
    const count = () => {
      const page = readPage(dir, "/studio/albums/drake/");
      return page.file ? page.rows?.find((r) => r.kind === "pictures")?.count : undefined;
    };
    expect(count()).toBe(2);
    tick("studio/albums/drake", ["/f/a.jpg", "/f/b.jpg", "/f/c.jpg"]);
    expect(count()).toBe(3);
    untick("studio/albums/drake", ["/f/a.jpg", "/f/b.jpg", "/f/c.jpg"]);
    expect(count()).toBe(0);
  });

  test("Pictures carries the covers; a page whose kind takes pictures has it before its first", () => {
    const dir = content({
      "studio/albums/fresh/page.yaml": "title: Fresh\ncovers: [3, 1, x]\n",
      "professional/research/a-paper/page.yaml": "title: A paper\n",
      "studio/clients/lee/page.yaml": "title: Lee\n",
    });
    expect(readPage(dir, "/studio/albums/fresh/")).toMatchObject({
      rows: [
        { id: "details" },
        { id: "top", text: "behind", covers: [3, 1] },
        { id: "facts" },
        { id: "pictures", count: 0, covers: [3, 1] },
      ],
    });
    expect(readPage(dir, "/professional/research/a-paper/")).toMatchObject({
      rows: [{ id: "details" }, { id: "facts" }],
    });
  });

  test("a page with nothing but a title has Details only; an address with no page has nothing", () => {
    const dir = content({ "page.yaml": "title: Mark Kurtz\n", "about/page.yaml": "- not a map\n" });
    // Home holds the site's own pictures, so it has Pictures too.
    expect(readPage(dir, "/")).toMatchObject({
      title: "Mark Kurtz",
      summary: "",
      rows: [{ id: "details" }, { id: "pictures", count: 0, covers: [] }],
    });
    expect(readPage(dir, "/about/")).toMatchObject({
      title: "",
      rows: [{ id: "details", text: "" }],
    });
    expect(readPage(dir, "/nowhere/")).toEqual({ address: "/nowhere/", file: undefined });
    expect(readPage(dir, "/.git/")).toEqual({ address: "/.git/", file: undefined });
  });

  test("a document that doesn't parse says where", () => {
    const dir = content({ "about/page.yaml": "title: [\n" });
    expect(() => readPage(dir, "/about/")).toThrow(InputError);
    expect(() => readPage(dir, "/about/")).toThrow(/^about\/page\.yaml: /);
  });

  test("rows: an id of their own, cut-short text, and things that aren't rows", () => {
    expect(rowOf({ media: [1], id: "pics" }, 0)).toEqual({
      id: "body.0",
      kind: "media",
      text: "",
      count: 1,
      anchor: "pics",
    });
    expect(rowOf({ cards: "talks", id: "talks" }, 1)).toMatchObject({ anchor: "talks" });
    expect(rowOf({ text: "x", id: "t" }, 2)).toMatchObject({ anchor: "t" });
    expect(rowOf({ section: null }, 3)).toEqual({
      id: "body.3",
      kind: "section",
      text: "",
      anchor: "",
    });
    expect(rowOf({ cards: null }, 4)).toEqual({ id: "body.4", kind: "cards", text: "" });
    expect(rowOf({ text: 3 }, 5)).toEqual({ id: "body.5", kind: "text", text: "" });
    expect(rowOf({ text: "\n\n" }, 6)).toMatchObject({ text: "" });
    expect(rowOf({ text: "a".repeat(100) }, 7)?.text).toBe(`${"a".repeat(79)}…`);
    expect(rowOf("words", 8)).toBeUndefined();
    expect(rowOf(["text"], 9)).toBeUndefined();
  });

  test("a section's jump link is its title, plain", () => {
    expect(rowOf({ section: "Port Lockroy, Day 2" }, 0)).toMatchObject({
      anchor: "port-lockroy-day-2",
    });
    expect(rowOf({ section: "  Café — Île!  " }, 0)).toMatchObject({ anchor: "cafe-ile" });
  });

  test("pictures come from the media record; none without one", () => {
    const dir = content({ "a/media.yaml": "kind: album\n", "b/media.yaml": "files: []\n" });
    expect(picturesIn(join(dir, "a"))).toBe(0);
    expect(picturesIn(join(dir, "b"))).toBe(0);
    expect(picturesIn(join(dir, "c"))).toBeUndefined();
  });

  test("the files a page shows are its record's files that aren't drafts", () => {
    const dir = content({
      "a/media.yaml": "files:\n  - n: 1\n  - { n: 2, draft: true }\n  - n: 3\n  - odd\n",
      "b/media.yaml": "kind: album\n",
    });
    expect(shownFilesIn(join(dir, "a"))).toEqual([1, 3]);
    expect(shownFilesIn(join(dir, "b"))).toEqual([]);
    expect(shownFilesIn(join(dir, "c"))).toBeUndefined();
  });

  test("the site's pictures are every page's shown pictures, by key", () => {
    const dir = content({
      "page.yaml": "title: Home\n",
      "media.yaml": "files:\n  - { n: 1, kind: image }\n  - { n: 2, kind: image, draft: true }\n",
      "lab/projects/a/page.yaml": "title: A\n",
      "lab/projects/a/media.yaml": "files:\n  - { n: 1, kind: pdf }\n  - { n: 12, kind: image }\n",
      "about/page.yaml": "title: About\n",
    });
    expect(pictureKeysIn(dir)).toEqual(["home/01", "lab/projects/a/12"]);
  });
});

describe("writing at once", { tags: ["smoke"] }, () => {
  test("changes only the keys it names and keeps every other line as written", () => {
    const dir = content({ "studio/albums/drake/page.yaml": ALBUM });
    const file = join(dir, "studio/albums/drake/page.yaml");
    const page = writePage(dir, "/studio/albums/drake/", stampOf(ALBUM), [
      { path: ["title"], value: "The Drake Passage" },
      { path: ["body", 1, "section"], value: "Crossing" },
    ]);
    const text = readFileSync(file, "utf8");
    expect(text).toBe(
      ALBUM.replace("title: The Drake\n", "title: The Drake Passage\n").replace(
        "- section: The Drake Passage",
        "- section: Crossing",
      ),
    );
    expect(page).toMatchObject({ title: "The Drake Passage", stamp: stampOf(text) });
  });

  test("a long list stays on its one line, and the file passes the format check", () => {
    const wrapped = `title: Toolkit
summary: What I use.
body:
  - gear: Cameras
    groups:
      Canon bodies: [EOS R5 Mark II, EOS R8 Mark II, EOS R50 V]
      Action and 360: [Insta360 X4, Insta360 X5, Insta360 X6, GoPro HERO13 Black, DJI Osmo Action 5 Pro, DJI Osmo 360]
`;
    const dir = content({ "toolkit/page.yaml": wrapped });
    writePage(dir, "/toolkit/", stampOf(wrapped), [{ path: ["summary"], value: "What I carry." }]);
    const text = readFileSync(join(dir, "toolkit/page.yaml"), "utf8");
    expect(text).toBe(wrapped.replace("What I use.", "What I carry."));
    expect(formatYaml("page.yaml", text)).toBe(text);
  });

  test("a one-line list given a record is written a line an item; plain again, it keeps its lines", () => {
    const was =
      "title: Toolkit\nsummary: What I use.\nbody:\n  - gear: Cameras\n    groups:\n      Canon bodies: [EOS R5 Mark II, EOS R8 Mark II]\n      Lenses: [RF 24-70mm]\n";
    const dir = content({ "toolkit/page.yaml": was });
    const group = ["body", 0, "groups", "Canon bodies"];
    writePage(dir, "/toolkit/", stampOf(was), [
      { path: group, value: [{ "EOS R5 Mark II": "My main body." }, "EOS R8 Mark II"] },
    ]);
    const text = readFileSync(join(dir, "toolkit/page.yaml"), "utf8");
    expect(text).toContain(
      "      Canon bodies:\n        - EOS R5 Mark II: My main body.\n        - EOS R8 Mark II\n",
    );
    // The group beside it stays as typed.
    expect(text).toContain("      Lenses: [RF 24-70mm]\n");
    writePage(dir, "/toolkit/", stampOf(text), [{ path: group, value: ["EOS R8 Mark II"] }]);
    expect(readFileSync(join(dir, "toolkit/page.yaml"), "utf8")).toContain(
      "      Canon bodies:\n        - EOS R8 Mark II\n",
    );
  });

  test("refuses a write of facts that breaks one of the kind's rules, and lets a broken page be put right", () => {
    const site =
      "labels:\n  orgs: [personal]\n  software:\n    kind: [tool]\n    role: [Creator]\n    status: [Active]\n";
    const facts = "  kind: tool\n  role: Creator\n  status: Active\n  org: personal\n";
    const was = `title: Tool\nsummary: A tool.\ndate: 2024\nfacts:\n  repo: markurtz/tool\n${facts}`;
    const file = "professional/software/tool/page.yaml";
    const dir = content({ [file]: was, "site.yaml": site });
    const at = "/professional/software/tool/";
    // The repo alone taken out leaves neither a repo nor an owner: refused, the file as it was.
    expect(() =>
      writePage(dir, at, stampOf(was), [{ path: ["facts", "repo"], value: undefined }]),
    ).toThrow(/page\.yaml would be refused: software has a repo/);
    expect(() =>
      writePage(dir, at, stampOf(was), [{ path: ["facts", "stars"], value: -1 }]),
    ).toThrow(/would be refused: stars: /);
    expect(readFileSync(join(dir, file), "utf8")).toBe(was);
    // Swapped in one write, it passes.
    const swapped = writePage(dir, at, stampOf(was), [
      { path: ["facts", "repo"], value: undefined },
      { path: ["facts", "owner"], value: "markurtz" },
    ]);
    expect(swapped.doc).toMatchObject({ facts: { owner: "markurtz" } });
    // A page broken by hand still takes a write that leaves its fault as it was, and the one
    // that puts it right; its body is its editors' own to check.
    const broken = `title: Tool\nsummary: A tool.\ndate: 2024\nfacts:\n${facts}`;
    writeFileSync(join(dir, file), broken);
    const titled = writePage(dir, at, stampOf(broken), [{ path: ["summary"], value: "Mine." }]);
    expect(
      writePage(dir, at, titled.stamp, [{ path: ["facts", "owner"], value: "markurtz" }]).doc,
    ).toMatchObject({ summary: "Mine.", facts: { owner: "markurtz" } });
  });

  test("a key the page didn't have goes where the format writes it", () => {
    const was = "title: Biscuits\ndate: 2024\nfacts:\n  course: bread\n";
    const dir = content({
      "lab/recipes/biscuits/page.yaml": was,
      "site.yaml": "labels:\n  recipes:\n    tag: [baking]\n",
    });
    writePage(dir, "/lab/recipes/biscuits/", stampOf(was), [
      { path: ["summary"], value: "Flaky." },
      { path: ["body"], value: [{ cook: "recipe" }] },
      { path: ["tags"], value: ["baking"] },
    ]);
    expect(readFileSync(join(dir, "lab/recipes/biscuits/page.yaml"), "utf8")).toBe(
      "title: Biscuits\nsummary: Flaky.\ndate: 2024\ntags: [baking]\nfacts:\n  course: bread\nbody:\n  - cook: recipe\n",
    );
  });

  test("an empty value takes the key out; the same value writes nothing", () => {
    const dir = content({ "about/page.yaml": "title: About\nsummary: Hi.\n" });
    const file = join(dir, "about/page.yaml");
    const first = writePage(dir, "/about/", stampOf("title: About\nsummary: Hi.\n"), [
      { path: ["summary"], value: "" },
    ]);
    expect(readFileSync(file, "utf8")).toBe("title: About\n");
    writePage(dir, "/about/", first.stamp, [
      { path: ["summary"] },
      { path: ["draft"], value: null },
    ]);
    expect(readFileSync(file, "utf8")).toBe("title: About\n");
  });

  test("refuses a file changed since it was read, a page with no document, and a title taken away", () => {
    const dir = content({ "about/page.yaml": "title: About\n", "list/page.yaml": "- a\n" });
    expect(() => writePage(dir, "/about/", "old", [{ path: ["title"], value: "x" }])).toThrow(
      StaleError,
    );
    const stamp = stampOf("title: About\n");
    expect(() => writePage(dir, "/about/", stamp, [{ path: ["title"], value: " " }])).toThrow(
      "a page needs a title",
    );
    expect(() => writePage(dir, "/about/", stamp, [{ path: ["title"] }])).toThrow(
      "a page needs a title",
    );
    expect(() => writePage(dir, "/about/", stamp, [{ path: [], value: 1 }])).toThrow(
      "names no key",
    );
    expect(() => writePage(dir, "/about/", stamp, [{ path: ["layout"], value: "x" }])).toThrow(
      "a page document has no layout",
    );
    expect(() => writePage(dir, "/about/", stamp, [{ path: [0], value: "x" }])).toThrow(
      "a page document has no 0",
    );
    expect(() => writePage(dir, "/none/", stamp, [{ path: ["title"], value: "x" }])).toThrow(
      "has no page.yaml",
    );
    expect(() => writePage(dir, "/.x/", stamp, [{ path: ["title"], value: "x" }])).toThrow(
      "has no page.yaml",
    );
    expect(() =>
      writePage(dir, "/list/", stampOf("- a\n"), [{ path: ["title"], value: "x" }]),
    ).toThrow("isn't a page document");
    expect(readFileSync(join(dir, "about/page.yaml"), "utf8")).toBe("title: About\n");
  });
});

describe("rows put in, moved and taken out", { tags: ["sanity"] }, () => {
  const PAGE = `title: About
body:
  # The heading.
  - section: Hi
  - text: First. # kept
  - section: More
  - text: Second.
`;

  /** Writes edits to a fresh copy of the page; its body after. */
  const after = (edits: Parameters<typeof writePage>[3], page = PAGE) => {
    const dir = content({ "about/page.yaml": page });
    writePage(dir, "/about/", stampOf(page), edits);
    return readFileSync(join(dir, "about/page.yaml"), "utf8");
  };

  test("a new row goes in where it's put, its neighbors' comments kept", () => {
    const text = after([{ path: ["body", 2], insert: [{ text: "Between." }] }]);
    expect(text).toContain("# The heading.\n  - section: Hi\n  - text: First. # kept\n");
    expect(text).toContain("  - text: Between.\n  - section: More\n");
    // A body the page doesn't have yet is made.
    expect(after([{ path: ["body", 0], insert: [{ text: "New." }] }], "title: A\n")).toBe(
      "title: A\nbody:\n  - text: New.\n",
    );
  });

  test("a section moves with its rows; a row comes out alone, or a section with its rows", () => {
    const moved = after([{ path: ["body", 2], count: 2, moveTo: 0 }]);
    expect(moved.indexOf("section: More")).toBeLessThan(moved.indexOf("section: Hi"));
    expect(moved).toContain("  - text: First. # kept\n");
    expect(after([{ path: ["body", 1], count: 1 }])).not.toContain("First.");
    const gone = after([{ path: ["body", 2], count: 2 }]);
    expect(gone).not.toContain("More");
    expect(gone).not.toContain("Second.");
  });

  test("refuses an edit that names no item, runs off its list, or isn't a list", () => {
    const bad: Parameters<typeof writePage>[3][] = [
      [{ path: ["body", "x"], insert: [1] }],
      [{ path: ["body", 9], insert: [1] }],
      [{ path: ["title", 0], insert: [1] }],
      [{ path: ["title", 0], count: 2 }],
      [{ path: ["body", 3], count: 2 }],
      [{ path: ["body", 99], count: 1 }],
      [{ path: ["body", 0], count: 0 }],
      [{ path: ["body", 0], moveTo: 9 }],
      [{ path: ["body", 0], moveTo: -1 }],
    ];
    for (const edits of bad) expect(() => after(edits)).toThrow(InputError);
  });
});

describe("a hosted post and a template", { tags: ["smoke"] }, () => {
  test("a post is read and written at the address the site shows; a template is no page", () => {
    const dir = content({
      "blog/posts/2023-03-a-post/page.yaml": "title: A post\n",
      "blog/posts/_example/page.yaml": "title: A template\n",
    });
    const post = readPage(dir, "/blog/a-post/");
    expect(post.file).toBe("blog/posts/2023-03-a-post/page.yaml");
    writePage(dir, "/blog/a-post/", stampOf("title: A post\n"), [
      { path: ["summary"], value: "Hi." },
    ]);
    expect(readFileSync(join(dir, "blog/posts/2023-03-a-post/page.yaml"), "utf8")).toBe(
      "title: A post\nsummary: Hi.\n",
    );
    // Written whole, by a rename: nothing half-written is left beside it.
    expect(readdirSync(join(dir, "blog/posts/2023-03-a-post"))).toEqual(["page.yaml"]);
    expect(readPage(dir, "/blog/_example/").file).toBeUndefined();
    expect(
      readPage(content({ "a/page.yaml": "title: A\n" }), "/blog/a-post/").file,
    ).toBeUndefined();
  });
});

describe("every page, for Search", { tags: ["sanity"] }, () => {
  test("lists Home first, then by address, by title or else folder, skipping hidden folders and templates", () => {
    const dir = content({
      "page.yaml": "title: Mark Kurtz\n",
      "studio/page.yaml": "title: Studio\n",
      "studio/albums/antarctica/page.yaml": "title: Silence\n",
      "about/page.yaml": "summary: no title\n",
      "blog/posts/2023-03-a-post/page.yaml": "title: A post\n",
      "blog/posts/_example/page.yaml": "title: A template\n",
      ".hidden/page.yaml": "title: Hidden\n",
      "labels/none.yaml": "x: 1\n",
    });
    expect(pagesIn(dir)).toEqual([
      { address: "/", title: "Mark Kurtz", kind: "home" },
      { address: "/about/", title: "about", kind: "about" },
      { address: "/blog/a-post/", title: "A post", kind: "post" },
      { address: "/studio/", title: "Studio", kind: "studio" },
      { address: "/studio/albums/antarctica/", title: "Silence", kind: "album" },
    ]);
    const bare = content({ "x/page.yaml": "title: X\n" });
    // A folder no kind holds lists with no kind.
    expect(pagesIn(bare)).toEqual([{ address: "/x/", title: "X" }]);
  });
});

// Which page document an address of the site shows, and the address a page's folder is shown at.
/** A pages folder with a page.yaml in each of these folders. */
const pages = tempFolder("manage-pages-");
for (const folder of [
  "",
  "lab/projects/coffee-table",
  "professional/software",
  "about",
  "toolkit",
  "blog/posts/2023-03-state-of-ml",
  "blog/posts/_example",
  "blog/explainers",
  "studio/clients",
  "studio/clients/terms",
  "studio/albums/antarctica",
  "über",
]) {
  mkdirSync(join(pages, folder), { recursive: true });
  writeFileSync(join(pages, pageFileOf(folder)), `title: ${folder || "Home"}\n`);
}
afterAll(() => rmSync(pages, { recursive: true, force: true }));

/** The folder of the page an address shows, or none. */
const folderAt = (address: string): string | undefined => {
  const page = readPage(pages, address);
  return "folder" in page ? page.folder : undefined;
};

describe("an address's page", { tags: ["smoke"] }, () => {
  test.each([
    ["/", ""],
    ["/lab/projects/coffee-table/", "lab/projects/coffee-table"],
    ["/professional/software", "professional/software"],
    ["/about/?x=1#top", "about"],
    ["http://127.0.0.1:5180/toolkit/", "toolkit"],
    ["/blog/state-of-ml/", "blog/posts/2023-03-state-of-ml"],
    ["/blog/explainers/", "blog/explainers"],
    ["/studio/clients/", "studio/clients"],
    ["/studio/clients/terms/", "studio/clients/terms"],
    ["/studio/albums/antarctica/", "studio/albums/antarctica"],
    ["/studio/albums/antarctica/12/", "studio/albums/antarctica"],
    ["/%C3%BCber/", "über"],
  ])("%s is the page in %j", (address, folder) => {
    expect(folderAt(address)).toBe(folder);
  });

  test("a template, a missing page and an address that can't be one are no page", () => {
    expect(folderAt("/blog/posts/_example/")).toBeUndefined();
    expect(folderAt("/blog/missing/")).toBeUndefined();
    expect(pageFolders(pages)).not.toContain("blog/posts/_example");
    expect(pageFolders(join(pages, "nowhere"))).toEqual([]);
  });

  test("an address that climbs out, names a hidden part or can't be read is no page", () => {
    // The address is read as the browser reads it: a dot-dot stays inside the site.
    expect(pathOf("/a/%2e%2e/b/")).toBe("b");
    expect(pathOf("/../../etc/")).toBe("etc");
    expect(pathOf("/.git/config")).toBeUndefined();
    expect(pathOf("/x/.env/")).toBeUndefined();
    expect(pathOf("/a%5Cb/")).toBeUndefined();
    expect(pathOf("/%E0%A4%A/")).toBeUndefined();
    expect(folderAt("/x/.env/")).toBeUndefined();
  });

  test("a folder's address is the way back", () => {
    for (const folder of pageFolders(pages)) expect(folderAt(shownAt(folder))).toBe(folder);
    expect(shownAt("")).toBe("/");
    expect(shownAt("blog/posts/2023-03-state-of-ml")).toBe("/blog/state-of-ml/");
  });

  test("a page's document is page.yaml in its folder", () => {
    expect(pageFileOf("")).toBe("page.yaml");
    expect(pageFileOf("about")).toBe("about/page.yaml");
  });
});
