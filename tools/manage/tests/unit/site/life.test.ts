// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An entry's life: made, copied, renamed and taken away, with every page that names it.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  deleteEntry,
  deletePlan,
  duplicateEntry,
  duplicateRow,
  duplicateRowIn,
  lifeOf,
  newEntry,
  newForm,
  PlanChangedError,
  renameEntry,
  renamePlan,
} from "../../../src/site/life.ts";
import { readPage, StaleError } from "../../../src/site/document.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

const SITE = `labels:
  orgs: [red-hat, neural-magic]
  software:
    kind: [library, tool]
    status: [Active]
    lang: [Python]
    role: [Creator]
  talks:
    kind: [talk]
  recipes:
    course: [main, bread]
    group: [beef]
    tag: [grill]
  projects:
    type: [woodworking]
    tag: [furniture]
    badge: [Done]
  posts:
    section: [lab]
    sub: [projects]
`;

const HOME = `title: Mark Kurtz
body:
  - section: Built in the open
  # The three I'm proudest of.
  - cards:
      - /professional/software/guidellm
      - /professional/software/guidellm-extra: "Its own words, and [a link](/professional/software/guidellm#use)."
    more: "[More software](/professional/software)"
  - section: Elsewhere
  - cards: [/professional/software/guidellm]
`;

const GUIDELLM = `title: GuideLLM
summary: Benchmark LLM deployments.
date: 2024
order: 1
facts:
  repo: vllm-project/guidellm
  kind: library
  role: Creator
  status: Active
  org: neural-magic
`;

const ROLE = `title: Red Hat
date: 2025
order: 1
facts:
  titles: [Member of Technical Staff]
  built:
    - /professional/software/guidellm
    - /professional/software/guidellm-extra
`;

const FILES: Record<string, string> = {
  "site.yaml": SITE,
  "page.yaml": HOME,
  "professional/page.yaml": "title: Professional\nbody:\n  - cards: experience\n",
  "professional/software/page.yaml": "title: Software\nbody:\n  - cards: software\n",
  "professional/software/guidellm/page.yaml": GUIDELLM,
  "professional/software/guidellm-extra/page.yaml": GUIDELLM.replace("GuideLLM", "Extra").replace(
    "order: 1",
    "order: 4",
  ),
  "professional/experience/red-hat/page.yaml": ROLE,
  "lab/recipes/page.yaml": "title: Recipes\nbody:\n  - cards: recipe\n",
  "lab/recipes/rolls/page.yaml": "title: Dinner Rolls\nfacts:\n  course: bread\n",
  "lab/recipes/rolls/recipe.cook": "Mix @flour{2%cups}.\n",
  "lab/recipes/chili/page.yaml": "title: Chili\nfacts:\n  course: main\n",
  "lab/recipes/chili/recipe.cook": "Serve with @./rolls{2} and @./rolls-sweet{}.\n",
  "lab/projects/page.yaml": "title: Projects\nbody:\n  - cards: project\n",
  "lab/projects/table/page.yaml": `title: Table
summary: A table.
date: 2019
pin: true
order: 3
covers: [1]
facts:
  type: woodworking
  build: {}
  steps: { "1": 2 }
body:
  - text: How I built it.
    after: 2
  - media: [1, 2]
`,
  "lab/projects/table/media.yaml": "files:\n  - n: 1\n  - n: 2\n",
  "lab/projects/table/guide.cook": "Cut the @boards{4}.\n",
  "blog/page.yaml": "title: Blog\nbody:\n  - cards: post\n",
  "blog/posts/2023-03-a-post/page.yaml":
    "title: A post\ndate: 2023-03-01\nfacts:\n  section: lab\n  sub: projects\n",
  "blog/posts/_example/page.yaml": "title: Example\n",
};

/** A content folder holding these files, by path. */
const content = (files: Record<string, string> = FILES): string => {
  const dir = scratch();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

const readIn = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");

const NOW = new Date("2026-12-23T12:00:00Z");

describe("what uses a page", { tags: ["smoke"] }, () => {
  test("lists every card, list and link that names it, by page and section", () => {
    const life = lifeOf(content(), "/professional/software/guidellm/");
    expect(life).toMatchObject({
      folder: "professional/software/guidellm",
      kind: "software",
      slug: "guidellm",
      draft: false,
      fixed: undefined,
      makes: [],
    });
    expect(life.usedBy.map((u) => [u.address, u.form, u.where])).toEqual([
      ["/", "card", "Built in the open"],
      ["/", "link", "Built in the open"],
      ["/", "card", "Elsewhere"],
      ["/professional/experience/red-hat/", "list", "built"],
    ]);
  });

  test("a list page makes the kinds its cards rows list; a list of posts makes both kinds", () => {
    const dir = content();
    expect(lifeOf(dir, "/professional/software/")).toMatchObject({
      kind: undefined,
      makes: ["software"],
      fixed: "it is one of the site's own pages",
    });
    expect(lifeOf(dir, "/blog/").makes).toEqual(["post", "external"]);
    expect(lifeOf(dir, "/lab/projects/table/").fixed).toMatch(/media host/);
    expect(() => lifeOf(dir, "/nowhere/")).toThrow(InputError);
  });
});

describe("rename", { tags: ["sanity"] }, () => {
  test("moves the folder and every pointer, written the way it was, with no other change", () => {
    const dir = content();
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    expect(plan.to).toBe("/professional/software/guide-llm/");
    expect(plan.changes.map((c) => c.change)).toEqual([
      "/professional/software/guide-llm",
      "/professional/software/guide-llm#use",
      "/professional/software/guide-llm",
      "/professional/software/guide-llm",
    ]);
    renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp);
    expect(existsSync(join(dir, "professional/software/guidellm"))).toBe(false);
    expect(readIn(dir, "professional/software/guide-llm/page.yaml")).toBe(GUIDELLM);
    expect(readIn(dir, "page.yaml")).toBe(
      HOME.replaceAll("/guidellm\n", "/guide-llm\n")
        .replace("guidellm#use", "guide-llm#use")
        .replace("[/professional/software/guidellm]", "[/professional/software/guide-llm]"),
    );
    // The entry whose slug starts the same is left alone.
    expect(readIn(dir, "page.yaml")).toContain("/professional/software/guidellm-extra:");
    expect(readIn(dir, "professional/experience/red-hat/page.yaml")).toBe(
      ROLE.replace("guidellm\n", "guide-llm\n"),
    );
  });

  test("moves a recipe another recipe uses, and a hosted post keeps its month", () => {
    const dir = content();
    const plan = renamePlan(dir, "/lab/recipes/rolls/", "buns");
    renameEntry(dir, "/lab/recipes/rolls/", "buns", plan.stamp);
    expect(readIn(dir, "lab/recipes/chili/recipe.cook")).toBe(
      "Serve with @./buns{2} and @./rolls-sweet{}.\n",
    );
    expect(readIn(dir, "lab/recipes/buns/recipe.cook")).toBe("Mix @flour{2%cups}.\n");
    const post = renamePlan(dir, "/blog/a-post/", "b-post");
    expect(post.to).toBe("/blog/b-post/");
    renameEntry(dir, "/blog/a-post/", "b-post", post.stamp);
    expect(existsSync(join(dir, "blog/posts/2023-03-b-post/page.yaml"))).toBe(true);
  });

  test("refuses media on the host, a bad or taken slug, a page of the site's own", () => {
    const dir = content();
    expect(() => renamePlan(dir, "/lab/projects/table/", "desk")).toThrow(/media host/);
    expect(() => renamePlan(dir, "/professional/software/guidellm/", "Guide LLM")).toThrow(
      /not a slug/,
    );
    expect(() => renamePlan(dir, "/professional/software/guidellm/", "guidellm-extra")).toThrow(
      /taken/,
    );
    expect(() => renamePlan(dir, "/professional/software/guidellm/", "guidellm")).toThrow(
      /has that slug/,
    );
    expect(() => renamePlan(dir, "/professional/software/", "code")).toThrow(/site's own/);
    expect(() => renamePlan(dir, "/../outside/", "x")).toThrow(InputError);
    expect(() => renamePlan(dir, "/blog/posts/_example/", "x")).toThrow(InputError);
  });

  test("changes nothing over a file that changed since the plan", () => {
    const dir = content();
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    writeFileSync(join(dir, "page.yaml"), `${HOME}# changed\n`);
    expect(() =>
      renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp),
    ).toThrow(PlanChangedError);
    expect(existsSync(join(dir, "professional/software/guidellm"))).toBe(true);
  });
});

describe("delete", { tags: ["sanity"] }, () => {
  test("plans what goes and what happens to each pointer, and changes nothing yet", () => {
    const dir = content();
    const plan = deletePlan(dir, "/professional/software/guidellm/");
    expect(plan).toMatchObject({
      title: "GuideLLM",
      files: ["page.yaml"],
      hosted: 0,
      next: "/professional/software/",
    });
    expect(plan.changes.map((c) => [c.address, c.change])).toEqual([
      ["/", "taken off"],
      ["/", "link becomes plain words"],
      ["/", "taken off"],
      ["/professional/experience/red-hat/", "taken out of the list"],
    ]);
    expect(existsSync(join(dir, "professional/software/guidellm"))).toBe(true);
    expect(deletePlan(dir, "/lab/projects/table/").hosted).toBe(2);
  });

  test("takes the folder and every pointer off; an emptied cards row goes whole", () => {
    const dir = content();
    const plan = deletePlan(dir, "/professional/software/guidellm/");
    deleteEntry(dir, "/professional/software/guidellm/", plan.stamp);
    expect(existsSync(join(dir, "professional/software/guidellm"))).toBe(false);
    expect(readIn(dir, "page.yaml")).toBe(`title: Mark Kurtz
body:
  - section: Built in the open
  # The three I'm proudest of.
  - cards:
      - /professional/software/guidellm-extra: "Its own words, and a link."
    more: "[More software](/professional/software)"
  - section: Elsewhere
`);
    expect(readIn(dir, "professional/experience/red-hat/page.yaml")).toBe(
      ROLE.replace("    - /professional/software/guidellm\n", ""),
    );
  });

  test("a recipe another uses becomes a plain ingredient; an emptied list of addresses goes", () => {
    const dir = content();
    deleteEntry(dir, "/lab/recipes/rolls/", deletePlan(dir, "/lab/recipes/rolls/").stamp);
    expect(readIn(dir, "lab/recipes/chili/recipe.cook")).toBe(
      "Serve with @dinner rolls{2} and @./rolls-sweet{}.\n",
    );
    const extra = deletePlan(dir, "/professional/software/guidellm-extra/");
    deleteEntry(dir, "/professional/software/guidellm-extra/", extra.stamp);
    const guide = deletePlan(dir, "/professional/software/guidellm/");
    deleteEntry(dir, "/professional/software/guidellm/", guide.stamp);
    expect(readIn(dir, "professional/experience/red-hat/page.yaml")).not.toContain("built");
  });

  test("refuses a page of the site's own, and a plan a file changed under", () => {
    const dir = content();
    expect(() => deletePlan(dir, "/")).toThrow(/site's own/);
    expect(() => deletePlan(dir, "/lab/recipes/")).toThrow(/site's own/);
    const plan = deletePlan(dir, "/lab/recipes/rolls/");
    writeFileSync(join(dir, "lab/recipes/chili/recipe.cook"), "changed\n");
    expect(() => deleteEntry(dir, "/lab/recipes/rolls/", plan.stamp)).toThrow(PlanChangedError);
    expect(existsSync(join(dir, "lab/recipes/rolls"))).toBe(true);
  });
});

describe("new", { tags: ["sanity"] }, () => {
  test("asks for a kind's required facts, and starts its date and place in the list", () => {
    const dir = content();
    expect(newForm(dir, "software", NOW)).toMatchObject({
      kind: "software",
      asks: ["summary", "kind", "role", "status", "org", "repo"],
      starts: { date: 2026, order: 5 },
    });
    expect(newForm(dir, "software", NOW).choices["kind"]).toEqual({
      values: [
        { value: "library", words: "library" },
        { value: "tool", words: "tool" },
      ],
      many: false,
    });
    expect(Object.keys(newForm(dir, "software", NOW).choices)).toEqual([
      "kind",
      "role",
      "status",
      "org",
    ]);
    expect(newForm(dir, "talk", NOW).choices["tags"]).toMatchObject({ many: true });
    expect(newForm(dir, "external", NOW)).toMatchObject({
      kind: "external",
      asks: ["section", "sub", "source", "url"],
      starts: { date: "2026-12-23" },
    });
    expect(newForm(dir, "recipe", NOW)).toMatchObject({
      kind: "recipe",
      asks: ["course"],
      starts: { date: 2026 },
    });
    expect(() => newForm(dir, "home", NOW)).toThrow(/no kind of entry/);
  });

  test("makes a draft from the title, with a slug no page has", () => {
    const dir = content();
    const made = newEntry(
      dir,
      {
        kind: "software",
        title: "GuideLLM",
        facts: {
          summary: "Again.",
          kind: "tool",
          role: "Creator",
          status: "Active",
          org: "red-hat",
          repo: "a/b",
        },
      },
      NOW,
    );
    expect(made).toEqual({
      ok: true,
      address: "/professional/software/guidellm-2/",
      folder: "professional/software/guidellm-2",
      // A card-only entry is shown on its list.
      shows: "/professional/software/",
    });
    expect(readIn(dir, "professional/software/guidellm-2/page.yaml")).toBe(`title: GuideLLM
summary: Again.
date: 2026
draft: true
order: 5
facts:
  kind: tool
  role: Creator
  status: Active
  org: red-hat
  repo: a/b
`);
  });

  test("names each problem by key, and writes nothing", () => {
    const dir = content();
    const made = newEntry(dir, { kind: "software", title: "Café", facts: { kind: "nope" } }, NOW);
    expect(made.ok).toBe(false);
    expect(Object.keys(made.ok ? {} : made.problems)).toEqual(
      expect.arrayContaining(["summary", "kind", "role", "status", "org"]),
    );
    expect(existsSync(join(dir, "professional/software/cafe"))).toBe(false);
    expect(newEntry(dir, { kind: "recipe", title: "  " }, NOW)).toEqual({
      ok: false,
      problems: { title: "a page needs a title" },
    });
    expect(
      newEntry(dir, {
        kind: "recipe",
        title: "Rolls",
        slug: "Bad Slug",
        facts: { course: "main" },
      }),
    ).toMatchObject({ ok: false, problems: { slug: expect.stringMatching(/not a slug/) } });
  });

  test("a recipe gets its Cooklang to fill, and a post its month in its folder", () => {
    const dir = content();
    const recipe = newEntry(dir, {
      kind: "recipe",
      title: "Crème brûlée",
      facts: { course: "main" },
    });
    expect(recipe).toMatchObject({ ok: true, folder: "lab/recipes/creme-brulee" });
    expect(readdirSync(join(dir, "lab/recipes/creme-brulee")).toSorted()).toEqual([
      "page.yaml",
      "recipe.cook",
    ]);
    const post = newEntry(
      dir,
      {
        kind: "external",
        title: "A post",
        facts: { section: "lab", sub: "projects", source: "Medium", url: "https://medium.com/x" },
      },
      NOW,
    );
    // Another month's post has the address /blog/a-post already.
    expect(post).toMatchObject({ ok: true, folder: "blog/posts/2026-12-a-post-2" });
  });
});

describe("duplicate", { tags: ["sanity"] }, () => {
  test("copies a page and its Cooklang as a draft, with nothing that names its pictures", () => {
    const dir = content();
    const made = duplicateEntry(dir, "/lab/projects/table/", "Table, again");
    expect(made).toMatchObject({ ok: true, folder: "lab/projects/table-again" });
    expect(readdirSync(join(dir, "lab/projects/table-again")).toSorted()).toEqual([
      "guide.cook",
      "page.yaml",
    ]);
    expect(readIn(dir, "lab/projects/table-again/page.yaml")).toBe(`title: Table, again
summary: A table.
date: 2019
draft: true
order: 4
facts:
  type: woodworking
  build: {}
body:
  - text: How I built it.
`);
    expect(duplicateEntry(dir, "/lab/projects/table/", " ")).toMatchObject({ ok: false });
    expect(duplicateEntry(dir, "/lab/projects/table/", "Table, again")).toMatchObject({
      folder: "lab/projects/table-again-2",
    });
  });

  test("copies a section with the rows under it, or one row, after itself", () => {
    const text = "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - section: B\n";
    expect(duplicateRowIn(text, 0)).toBe(
      "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - section: A\n  - text: One\n  - section: B\n",
    );
    expect(duplicateRowIn(text, 1)).toBe(
      "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - text: One\n  - section: B\n",
    );
    expect(() => duplicateRowIn(text, 9)).toThrow(InputError);
    const dir = content();
    const page = readPage(dir, "/");
    if (page.file === undefined) throw new Error("no page");
    expect(() => duplicateRow(dir, "/", "old", 0)).toThrow(StaleError);
    expect(duplicateRow(dir, "/", page.stamp, 2).rows.map((r) => r.kind)).toEqual([
      "details",
      "section",
      "cards",
      "section",
      "cards",
      "section",
      "cards",
    ]);
  });
});
