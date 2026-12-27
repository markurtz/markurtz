// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An entry's life: made, copied, renamed and taken away, with every page that names it.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  deleteEntry,
  deletePlan,
  duplicateEntry,
  duplicateRow,
  lifeOf,
  newEntry,
  newForm,
  PlanChangedError,
  renameEntry,
  renamePlan,
} from "../../../src/site/life.ts";
import { type PageView, readPage, StaleError } from "../../../src/site/document.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

// A test makes a folder's move fail, as a full disk or a held folder would.
vi.mock("node:fs", async (load) => {
  const real = await load<typeof import("node:fs")>();
  return { ...real, renameSync: vi.fn<typeof real.renameSync>(real.renameSync) };
});
/** The move itself, for a test that lets some through. */
const { renameSync: move } = await vi.importActual<typeof import("node:fs")>("node:fs");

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
  studio:
    kind: [photo, video]
    region: [Americas, Polar]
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
facts:
  repo: vllm-project/guidellm
  kind: library
  role: Creator
  status: Active
  org: neural-magic
`;

const ROLE = `title: Red Hat
date: 2025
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
  "professional/software/guidellm-extra/page.yaml": GUIDELLM.replace("GuideLLM", "Extra"),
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
      // A role is shown only as a card: it is seen at its card on its list.
      ["/professional/#red-hat", "list", "built"],
    ]);
  });

  test("says where each of a page's pictures shows: a cover, a card, a run in a section", () => {
    const dir = content({
      ...FILES,
      "page.yaml": `covers: [1]\n${HOME}`,
      "lab/recipes/rolls/page.yaml": "title: Dinner Rolls\nfacts:\n  img: home/02\n",
      "lab/recipes/chili/page.yaml": "title: Chili\nfacts:\n  img: lab/projects/table/01\n",
    });
    expect(lifeOf(dir, "/").pictures).toEqual([
      { n: 1, address: "/", title: "Mark Kurtz", as: "cover" },
      { n: 2, address: "/lab/recipes/rolls/", title: "Dinner Rolls", as: "card" },
    ]);
    expect(lifeOf(dir, "/lab/projects/table/").pictures).toEqual([
      { n: 1, address: "/lab/projects/table/", title: "Table", as: "cover" },
      { n: 1, address: "/lab/projects/table/", title: "Table", as: "body" },
      { n: 2, address: "/lab/projects/table/", title: "Table", as: "body" },
      { n: 1, address: "/lab/recipes/chili/", title: "Chili", as: "card" },
    ]);
    const shown = content({
      ...FILES,
      "lab/projects/table/page.yaml":
        "title: Table\nbody:\n  - nothing\n  - section: Glue up\n  - media: [3, other/01]\n",
      // A page with nothing written yet names no pictures.
      "lab/projects/bench/page.yaml": "",
    });
    expect(lifeOf(shown, "/lab/projects/table/").pictures).toEqual([
      { n: 3, address: "/lab/projects/table/", title: "Table", as: "body", where: "Glue up" },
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

  test("a pointer inside a picked card's own words moves with the card it is in", () => {
    const home = HOME.replace("guidellm#use", "guidellm-extra#use").replace(
      'more: "[More software](/professional/software)"',
      'more: "[More](/professional/software/guidellm-extra)"',
    );
    const dir = content({ ...FILES, "page.yaml": home });
    const plan = renamePlan(dir, "/professional/software/guidellm-extra/", "extra");
    renameEntry(dir, "/professional/software/guidellm-extra/", "extra", plan.stamp);
    expect(readIn(dir, "page.yaml")).toBe(home.replaceAll("guidellm-extra", "extra"));
  });

  test("a move that fails takes back every file written, and the site is as it was", () => {
    const dir = content();
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    vi.mocked(renameSync).mockImplementationOnce(() => {
      throw new Error("the folder is held");
    });
    expect(() =>
      renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp),
    ).toThrow("the folder is held");
    expect(readIn(dir, "page.yaml")).toBe(HOME);
    expect(readdirSync(dir).filter((f) => f.endsWith(".writing"))).toEqual([]);
    expect(existsSync(join(dir, "professional/software/guidellm/page.yaml"))).toBe(true);
  });

  test("a file that can't take its place puts back the ones that did, and the folder", () => {
    const dir = content();
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    const before = readdirSync(dir, { recursive: true }).toSorted();
    // The folder moves, one file takes its place, and the next can't.
    let calls = 0;
    vi.mocked(renameSync).mockImplementation((from, to) => {
      calls += 1;
      if (calls === 3) throw new Error("the disk is full");
      move(from, to);
    });
    expect(() =>
      renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp),
    ).toThrow("the disk is full");
    vi.mocked(renameSync).mockImplementation(move);
    expect(readdirSync(dir, { recursive: true }).toSorted()).toEqual(before);
    for (const [file, text] of Object.entries(FILES)) expect(readIn(dir, file)).toBe(text);
    // A copy that can't place its second file takes the first away again.
    calls = 1;
    vi.mocked(renameSync).mockImplementation((from, to) => {
      calls += 1;
      if (calls === 3) throw new Error("the disk is full");
      move(from, to);
    });
    expect(() => duplicateEntry(dir, "/lab/projects/table/", "Table, again")).toThrow(
      "the disk is full",
    );
    vi.mocked(renameSync).mockImplementation(move);
    expect(readdirSync(join(dir, "lab/projects/table-again"))).toEqual([]);
  });

  test("tells where the folder went once it has, and reads past a folder or a hidden file in it", () => {
    const dir = content();
    mkdirSync(join(dir, "professional/software/guidellm/drafts"));
    writeFileSync(join(dir, "professional/software/guidellm/drafts/old.md"), "Old.\n");
    writeFileSync(join(dir, "professional/software/guidellm/.DS_Store"), "\0");
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    const moved = vi.fn<(from: string, to: string) => void>();
    renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp, moved);
    expect(moved.mock.calls).toEqual([
      ["professional/software/guidellm", "professional/software/guide-llm"],
    ]);
    expect(readIn(dir, "professional/software/guide-llm/drafts/old.md")).toBe("Old.\n");
    // A delete still says everything that goes with the folder.
    expect(deletePlan(dir, "/professional/software/guide-llm/").files).toEqual([
      ".DS_Store",
      "drafts",
      "page.yaml",
    ]);
  });

  test("leaves alone a file another write has under way beside the same page", () => {
    const dir = content();
    const plan = renamePlan(dir, "/professional/software/guidellm/", "guide-llm");
    writeFileSync(join(dir, "page.yaml.writing"), "another write");
    renameEntry(dir, "/professional/software/guidellm/", "guide-llm", plan.stamp);
    expect(readIn(dir, "page.yaml.writing")).toBe("another write");
    expect(readdirSync(dir).filter((f) => f.endsWith(".writing"))).toEqual(["page.yaml.writing"]);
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
      ["/professional/#red-hat", "taken out of the list"],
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

  test("copies the folder into the trash first, and says what went once it has", () => {
    const dir = content();
    const bin = join(scratch(), "bin");
    const gone = vi.fn<(folder: string, title: string) => void>();
    const plan = deletePlan(dir, "/lab/projects/table/");
    deleteEntry(dir, "/lab/projects/table/", plan.stamp, bin, gone);
    expect(gone.mock.calls).toEqual([["lab/projects/table", "Table"]]);
    expect(existsSync(join(dir, "lab/projects/table"))).toBe(false);
    for (const file of ["page.yaml", "media.yaml", "guide.cook"])
      expect(readIn(bin, `lab/projects/table/${file}`)).toBe(FILES[`lab/projects/table/${file}`]);
    // A delete that fails keeps the page and leaves no second copy in the trash.
    const other = join(scratch(), "bin");
    const again = deletePlan(dir, "/professional/software/guidellm/");
    vi.mocked(renameSync).mockImplementationOnce(() => {
      throw new Error("the disk is full");
    });
    expect(() =>
      deleteEntry(dir, "/professional/software/guidellm/", again.stamp, other, gone),
    ).toThrow("the disk is full");
    expect(existsSync(other)).toBe(false);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(readIn(dir, "professional/software/guidellm/page.yaml")).toBe(GUIDELLM);
    expect(readIn(dir, "page.yaml")).toBe(HOME);
  });

  test("an entry with no list above it goes back to the site's top", () => {
    const { "page.yaml": _home, "lab/recipes/page.yaml": _list, ...rest } = FILES;
    expect(deletePlan(content(rest), "/lab/recipes/rolls/").next).toBe("/");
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
  test("asks only what can't be held for later, and starts its date", () => {
    const dir = content();
    // Every other fact a draft needs is guessed or held: a software entry is asked its repo.
    expect(newForm(dir, "software", NOW)).toMatchObject({
      kind: "software",
      asks: ["repo"],
      choices: {},
      starts: { date: "2026-12-23" },
      date: "day",
    });
    expect(newForm(dir, "external", NOW)).toMatchObject({ asks: ["url"], date: "day" });
    // The day is this machine's: an evening in Chicago is still that day, though UTC is on the next.
    vi.stubEnv("TZ", "America/Chicago");
    expect(newForm(dir, "software", new Date("2026-12-24T01:30:00Z")).starts).toEqual({
      date: "2026-12-23",
    });
    vi.unstubAllEnvs();
    // A recipe is asked how many it serves, for its Cooklang, four to start; any day dates it.
    expect(newForm(dir, "recipe", NOW)).toMatchObject({
      kind: "recipe",
      asks: ["servings"],
      numbers: ["servings"],
      starts: { date: 2026, servings: 4 },
      date: "day",
    });
    expect(newForm(dir, "recipe", NOW)).not.toHaveProperty("folder");
    // A label whose list is empty can't be guessed: it is asked, with nothing to choose yet.
    const bare = content({
      ...FILES,
      "site.yaml": SITE.replace(
        "  projects:\n    type: [woodworking]\n",
        "  projects:\n    type: []\n",
      ),
    });
    expect(newForm(bare, "project", NOW)).toMatchObject({
      asks: ["type"],
      choices: { type: { values: [], many: false } },
    });
    expect(() => newForm(dir, "home", NOW)).toThrow(/no kind of entry/);
  });

  test("an album starts from its folder, and a kind's date takes what its rule takes", () => {
    const dir = content({
      ...FILES,
      "studio/albums/trip/page.yaml":
        "title: Trip\nsummary: A trip.\ndate: 2024-12-23\ntags: [photo]\nfacts:\n  region: Polar\n  place: Ice\n  camera: R8\n  editor: Lightroom\n",
    });
    expect(newForm(dir, "album", NOW)).toMatchObject({ folder: true, date: "day" });
    const made = newEntry(dir, { kind: "album", title: "Ice", facts: { date: "2025-01-04" } }, NOW);
    expect(made.ok ? {} : made.problems).toEqual({});
    expect(made).toMatchObject({ ok: true, folder: "studio/albums/ice" });
    expect(readIn(dir, "studio/albums/ice/page.yaml")).toContain("date: 2025-01-04\n");
    // Nothing typed: it keeps the day New started with.
    expect(
      newEntry(dir, { kind: "album", title: "Ice two", facts: { date: " " } }, NOW),
    ).toMatchObject({ ok: true });
    expect(readIn(dir, "studio/albums/ice-two/page.yaml")).toContain("date: 2026\n");
    // Its region is the one most albums take.
    expect(readIn(dir, "studio/albums/ice/page.yaml")).toContain(
      "region: Polar # [confirm the region]",
    );
  });

  test("starts a fact with the value most of its kind's entries share, if most share one", () => {
    // Both software entries are written from the same repo.
    expect(newForm(content(), "software", NOW).suggests).toEqual({ repo: "vllm-project/guidellm" });
    const extra = "professional/software/guidellm-extra/page.yaml";
    const two = content({
      ...FILES,
      [extra]: (FILES[extra] as string).replace("guidellm\n", "other\n"),
    });
    expect(newForm(two, "software", NOW).suggests).toEqual({});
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
date: 2026-12-23
draft: true
facts:
  repo: a/b
  kind: tool
  role: Creator
  status: Active
  org: red-hat
`);
  });

  test("names each problem by key, and writes nothing", () => {
    const dir = content();
    // A value typed stays as typed, for its problem to show; only what is left out is held.
    const made = newEntry(dir, { kind: "software", title: "Café", facts: { kind: "nope" } }, NOW);
    expect(made.ok).toBe(false);
    expect(Object.keys(made.ok ? {} : made.problems)).toEqual(expect.arrayContaining(["kind", ""]));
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
    // A slug another page has, a key that isn't the kind's, and a title with nothing to slug.
    const more = newEntry(dir, {
      kind: "recipe",
      title: "Rolls",
      slug: "rolls",
      facts: { course: "main", servings: 2, facts: "words" },
    });
    expect(more).toMatchObject({
      ok: false,
      problems: {
        slug: expect.stringMatching(/taken/),
        facts: expect.stringMatching(/page key/),
      },
    });
    expect(() => newEntry(dir, { kind: "recipe", title: "!!!" })).toThrow(/letters or digits/);
  });

  test("a recipe gets its Cooklang to fill, and a post its month in its folder", () => {
    const dir = content();
    expect(
      newEntry(dir, { kind: "recipe", title: "Crème brûlée", facts: { servings: "none" } }),
    ).toMatchObject({ ok: false, problems: { servings: expect.stringMatching(/whole number/) } });
    const recipe = newEntry(dir, {
      kind: "recipe",
      title: "Crème brûlée",
      facts: { course: "main", servings: 6 },
    });
    expect(recipe).toMatchObject({ ok: true, folder: "lab/recipes/creme-brulee" });
    expect(readdirSync(join(dir, "lab/recipes/creme-brulee")).toSorted()).toEqual([
      "page.yaml",
      "recipe.cook",
    ]);
    // The servings go to its Cooklang, never its page.
    expect(readIn(dir, "lab/recipes/creme-brulee/recipe.cook")).toBe(
      "---\nservings: 6\n---\n\n[confirm the steps]\n",
    );
    expect(readIn(dir, "lab/recipes/creme-brulee/page.yaml")).not.toContain("servings");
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
    // A post's date is a day: a month typed is no day, and says so at its field.
    expect(
      newEntry(dir, { kind: "post", title: "Later", facts: { date: "2026-05" } }, NOW),
    ).toMatchObject({ ok: false, problems: { date: expect.any(String) } });
  });

  test("holds every fact left out: a word fact marked, a label guessed with its mark beside", () => {
    const dir = content();
    const made = newEntry(
      dir,
      { kind: "software", title: "Held", facts: { repo: "a/b", date: "2025-02-03" } },
      NOW,
    );
    expect(made).toMatchObject({ ok: true, folder: "professional/software/held" });
    const text = readIn(dir, "professional/software/held/page.yaml");
    expect(text).toBe(`title: Held
summary: "[confirm the summary]"
date: 2025-02-03
draft: true
facts:
  repo: a/b
  kind: library # [confirm the kind]
  role: Creator # [confirm the role]
  status: Active # [confirm the status]
  org: neural-magic # [confirm the org]
`);
    // The draft's screen lists them: a fact to fill in, and each guess with its value.
    const page = readPage(dir, "/professional/software/held/");
    expect("toFill" in page && page.toFill).toEqual([
      { path: ["summary"] },
      { path: ["facts", "kind"], guess: "library" },
      { path: ["facts", "role"], guess: "Creator" },
      { path: ["facts", "status"], guess: "Active" },
      { path: ["facts", "org"], guess: "neural-magic" },
    ]);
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

  test("a copy leaves a folder inside the page and a hidden file where they are", () => {
    const dir = content();
    mkdirSync(join(dir, "lab/projects/table/drafts"));
    writeFileSync(join(dir, "lab/projects/table/.DS_Store"), "\0");
    expect(duplicateEntry(dir, "/lab/projects/table/", "Table, again")).toMatchObject({ ok: true });
    expect(readdirSync(join(dir, "lab/projects/table-again")).toSorted()).toEqual([
      "guide.cook",
      "page.yaml",
    ]);
  });

  test("a copy keeps a fact's links to addresses, not those to its files by number", () => {
    const dir = content({
      ...FILES,
      "lab/projects/bench/page.yaml":
        "title: Bench\nfacts:\n  type: woodworking\n  links:\n    plans: 3\n    video: https://example.com/v\n",
    });
    duplicateEntry(dir, "/lab/projects/bench/", "Bench two");
    expect(readIn(dir, "lab/projects/bench-two/page.yaml")).toBe(
      "title: Bench two\ndraft: true\nfacts:\n  type: woodworking\n  links:\n    video: https://example.com/v\n",
    );
  });

  test("a copy of a draft, of a page of pictures only, or with no facts, keeps what it can", () => {
    const dir = content({
      ...FILES,
      "lab/projects/shelf/page.yaml":
        "title: Shelf\ndraft: true\nfacts:\n  type: woodworking\n  design:\n    plans: 2\n    notes: Pine.\nbody:\n  - media: [1]\n",
      "lab/projects/stool/page.yaml": "title: Stool\n",
    });
    duplicateEntry(dir, "/lab/projects/shelf/", "Shelf two");
    expect(readIn(dir, "lab/projects/shelf-two/page.yaml")).toBe(
      "title: Shelf two\ndraft: true\nfacts:\n  type: woodworking\n  design:\n    notes: Pine.\n",
    );
    duplicateEntry(dir, "/lab/projects/stool/", "Stool two");
    expect(readIn(dir, "lab/projects/stool-two/page.yaml")).toBe("title: Stool two\ndraft: true\n");
    expect(duplicateEntry(dir, "/lab/projects/stool/", "Stool", "table")).toMatchObject({
      ok: false,
      problems: { slug: expect.stringMatching(/taken/) },
    });
  });

  test("a row is copied only in a page.yaml", () => {
    expect(() => duplicateRow(content(), "/professional/experience/", "s", 0)).toThrow(
      /no page.yaml/,
    );
  });

  test("copies a section with the rows under it, or one row, after itself", () => {
    const text = "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - section: B\n";
    const dir = content();
    const home = join(dir, "page.yaml");
    const was = readFileSync(home, "utf8");
    /** The words of a page made of `text` with one of its rows copied. */
    const copied = (row: number): string => {
      writeFileSync(home, text);
      const { stamp } = readPage(dir, "/") as PageView;
      duplicateRow(dir, "/", stamp, row);
      return readFileSync(home, "utf8");
    };
    expect(copied(0)).toBe(
      "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - section: A\n  - text: One\n  - section: B\n",
    );
    expect(copied(1)).toBe(
      "title: T\nbody:\n  - section: A\n    id: a\n  - text: One\n  - text: One\n  - section: B\n",
    );
    expect(() => copied(9)).toThrow(InputError);
    writeFileSync(home, was);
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
      // Home holds the site's own pictures.
      "pictures",
    ]);
  });
});
