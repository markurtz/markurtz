// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The kind registry: which kind a folder holds, each kind's rules, and addresses.
import { describe, expect, test } from "vitest";
import {
  dirOf,
  ADDRESS_LISTS,
  addressOf,
  factKeys,
  folderOf,
  KINDS,
  kindAt,
  kindNamed,
  kindSchema,
  labelsFrom,
} from "../../src/kinds";
import {
  hasCovers,
  ITEM_KINDS,
  itemPath,
  ITEMS,
  type ItemKind,
} from "@markurtz/media-contract/records";
import { problemsOf, readPage } from "../../src/short";
import { readSite } from "../../src/site";

/** The settings a test needs: every list a kind's facts name, with a value or two. */
const SITE = readSite({
  labels: {
    orgs: ["red-hat", "neural-magic"],
    software: { kind: ["library"], status: ["Active"], lang: ["Python"], role: ["Creator"] },
    research: { kind: ["Paper"], topic: ["sparsity"] },
    talks: { kind: ["talk"] },
    projects: { type: ["woodworking"], tag: ["furniture"], badge: ["In progress"] },
    recipes: { course: { main: "Mains" }, group: ["beef"], tag: ["grill"] },
    experiments: { status: ["Done"], tag: ["llm"] },
    studio: { kind: ["photo"], region: ["Polar"] },
    posts: { section: ["professional"], sub: ["software"] },
  },
});
const label = labelsFrom(SITE);

/** A page's problems, read from its short form by its kind, as the site reports them. */
const problems = (name: string, raw: unknown): string[] => {
  const kind = kindNamed(name);
  const read = readPage(raw, kind.shape);
  const r = kindSchema(kind, label).safeParse(read.page);
  return problemsOf(read, r.success ? [] : r.error.issues);
};

describe("which kinds take pictures and files", { tags: ["sanity"] }, () => {
  test("a kind has media where the media records let its items take files; experiments do", () => {
    const items = KINDS.filter((k) => k.name in ITEMS);
    expect(items.map((k) => k.name)).toContain("experiment");
    for (const k of items)
      expect([k.name, k.media]).toEqual([k.name, ITEMS[k.name as ItemKind].takes.length > 0]);
    expect(kindNamed("experiment").media).toBe(true);
  });
});

describe("which kinds have a page document with covers", { tags: ["sanity"] }, () => {
  test("the media records name the kinds whose entries are pages with media of their own", () => {
    const items = KINDS.filter((k) => k.name in ITEMS);
    for (const k of items)
      expect([k.name, hasCovers(itemPath(k.name as ItemKind, "one"))]).toEqual([
        k.name,
        Boolean(k.page && k.media),
      ]);
    // An item of any other kind, such as a client gallery, has none.
    for (const kind of ITEM_KINDS.filter((k) => !items.some((x) => x.name === k)))
      expect([kind, hasCovers(itemPath(kind, "one"))]).toEqual([kind, false]);
  });
});

describe("ADDRESS_LISTS", { tags: ["sanity"] }, () => {
  test("holds every facts key whose items are pages' addresses, whatever kind of page they take", () => {
    expect([...ADDRESS_LISTS].toSorted()).toEqual(["built", "related"]);
  });
});

describe("dirOf", { tags: ["smoke"] }, () => {
  test("names the folder a kind's entries sit in, or its own page's folder", () => {
    expect(dirOf("software")).toBe("professional/software");
    expect(dirOf("experience")).toBe("professional/experience");
    expect(dirOf("software list")).toBe("professional/software");
    expect(dirOf("client terms")).toBe("studio/clients/terms");
    expect(dirOf("home")).toBe("");
    expect(() => dirOf("nothing")).toThrow('no kind "nothing"');
  });

  test("a kind that holds pictures and files keeps them where the media records say", () => {
    for (const [kind, item] of [
      ["album", "album"],
      ["project", "project"],
      ["recipe", "recipe"],
      ["experiment", "experiment"],
      ["talk", "talk"],
      ["research", "paper"],
      ["post", "post"],
      ["external", "post"],
      ["clients", "gallery"],
    ] as const)
      expect([kind, dirOf(kind)]).toEqual([kind, ITEMS[item].folder]);
  });
});

describe("kindAt", { tags: ["smoke"] }, () => {
  test("a folder of entries holds its kind; a page of its own holds its own kind", () => {
    expect(kindAt("professional/software/guidellm")?.name).toBe("software");
    expect(kindAt("/lab/recipes/biscuits/")?.name).toBe("recipe");
    expect(kindAt("")?.name).toBe("home");
    expect(kindAt("lab/recipes")?.name).toBe("recipes list");
    expect(kindAt("about")?.name).toBe("about");
    // A slug is a name of its own: never the folder above, itself, or a template.
    for (const at of [
      "professional/software/..",
      "professional/software/.",
      "professional/software/Guide LLM",
      "professional/software/-x",
      "blog/posts/_example",
    ])
      expect(kindAt(at)).toBeUndefined();
    expect(kindAt("lab/recipes/a/b")).toBeUndefined();
    expect(kindAt("nowhere")).toBeUndefined();
  });

  test("a post with a source was published elsewhere", () => {
    expect(kindAt("blog/posts/2023-03-a")?.name).toBe("post");
    expect(kindAt("blog/posts/2023-03-a", { source: "Medium" })?.name).toBe("external");
  });

  test("a page of its own is named by address", () => {
    const about = kindNamed("home");
    expect(kindAt("about", {}, new Map([["about", about]]))).toBe(about);
  });

  test("a kind that isn't there is named", () => {
    expect(() => kindNamed("nope")).toThrow('no kind "nope"');
  });
});

describe("addresses", { tags: ["smoke"] }, () => {
  test("a folder is its address, but a hosted post shows without its month", () => {
    expect(addressOf("professional/software/guidellm")).toBe("/professional/software/guidellm");
    expect(addressOf("blog/posts/2023-03-state-of-ml")).toBe("/blog/state-of-ml");
    expect(addressOf("")).toBe("/");
  });

  test("an address names its page's folder", () => {
    const folders = ["", "about", "studio/albums/antarctica", "blog/posts/2023-03-state-of-ml"];
    expect(folderOf("/", folders)).toBe("");
    expect(folderOf("/studio/albums/antarctica/", folders)).toBe("studio/albums/antarctica");
    expect(folderOf("/blog/state-of-ml/?x=1#top", folders)).toBe("blog/posts/2023-03-state-of-ml");
    expect(folderOf("/about", folders)).toBe("about");
    expect(folderOf("/nowhere/", folders)).toBeUndefined();
    expect(folderOf("/studio/albums/antarctica/12/", folders)).toBe("studio/albums/antarctica");
    expect(folderOf("/nowhere/12", folders)).toBeUndefined();
  });
});

/** A software entry's problems, with these facts beside the ones every entry needs. */
const entry = (facts: Record<string, unknown>) =>
  problems("software", {
    title: "x",
    summary: "y",
    date: 2024,
    facts: { kind: "library", role: "Creator", status: "Active", org: "red-hat", ...facts },
  });

/** A talk's problems with this picture. */
const talkWith = (img: unknown) =>
  problems("talk", {
    title: "A talk",
    date: 2024,
    tags: ["talk"],
    facts: { venue: "Ames", org: "red-hat", event: "https://a.test/", img },
  });

describe("kind schemas", { tags: ["sanity"] }, () => {
  test("every kind's facts are its own keys, not the shared ones", () => {
    expect(factKeys(kindNamed("software"), label)).toEqual([
      "repo",
      "owner",
      "kind",
      "role",
      "lang",
      "status",
      "stars",
      "org",
      "closed",
      "url",
    ]);
    for (const k of KINDS) expect(factKeys(k, label)).not.toContain("title");
  });

  test("a software entry, a paper and a talk read from their short form", () => {
    expect(
      problems("software", {
        title: "guidellm",
        summary: "Benchmark.",
        date: 2024,
        tags: [],
        priority: 2,
        facts: {
          repo: "vllm-project/guidellm",
          kind: "library",
          role: "Creator",
          lang: "Python",
          status: "Active",
          org: "red-hat",
        },
      }),
    ).toEqual([]);
    expect(
      problems("research", {
        title: "A paper",
        date: 2022,
        tags: ["sparsity"],
        facts: {
          kind: "Paper",
          authors: "M. Kurtz",
          venue: "ICML",
          org: "neural-magic",
          links: { arXiv: "https://arxiv.org/abs/1", PDF: 1 },
        },
      }),
    ).toEqual([]);
    expect(
      problems("talk", {
        title: "A talk",
        date: "2026-10",
        tags: ["talk"],
        facts: { venue: "MIT", org: "red-hat" },
      }),
    ).toEqual([]);
    expect(
      problems("talk", {
        title: "T",
        date: "2026-10-01",
        tags: ["talk"],
        facts: { venue: "V", org: "red-hat" },
      }),
    ).toEqual([]);
    // A day orders an entry among the others of its month; one the calendar lacks is refused.
    expect(
      problems("talk", {
        title: "T",
        date: "2026-02-30",
        tags: ["talk"],
        facts: { venue: "V", org: "red-hat" },
      }),
    ).toEqual(["date: a day the calendar has, such as 2024-02-29"]);
  });

  test("dates as YAML may give them: a year as a number or text, a day as a Date", () => {
    const talk = { title: "T", tags: ["talk"], facts: { venue: "V", org: "red-hat" } };
    expect(problems("talk", { ...talk, date: 2026 })).toEqual([]);
    const project = {
      title: "S",
      summary: "S.",
      tags: [],
      facts: { type: "woodworking", build: {} },
    };
    expect(problems("project", { ...project, date: "2024" })).toEqual([]);
    const post = { title: "P", facts: { section: "professional", sub: "software" } };
    expect(problems("post", { ...post, date: new Date("2025-06-20T00:00:00Z") })).toEqual([]);
    expect(problems("post", { ...post, date: 2025 })).toEqual([
      "date: one day, such as 2025-06-20",
    ]);
    const elsewhere = { ...post, facts: { ...post.facts, source: "S", archived: true } };
    expect(problems("external", { ...elsewhere, date: new Date("2021-03-01T00:00:00Z") })).toEqual(
      [],
    );
  });

  test("a label site.yaml doesn't list is named with its list", () => {
    expect(
      problems("software", {
        title: "x",
        summary: "y",
        date: 2024,
        tags: [],
        facts: { owner: "o", kind: "app", role: "Creator", status: "Active", org: "red-hat" },
      }),
    ).toEqual([`facts.kind: unknown software.kind label "app"; add it to site.yaml's labels`]);
  });

  test("software has a repo on GitHub, or an owner when it has none", () => {
    expect(entry({ repo: "vllm-project/guidellm" })).toEqual([]);
    expect(entry({ owner: "neuralmagic", closed: true })).toEqual([]);
    expect(entry({})).toHaveLength(1);
    expect(entry({ repo: "a/b", owner: "a" })).toHaveLength(1);
    expect(entry({ repo: "guidellm" })[0]).toMatch(/a GitHub repository, such as/);
  });

  test("a role, a school and their rules", () => {
    const role = {
      title: "Red Hat",
      date: 2025,
      facts: {
        titles: ["Member of Technical Staff"],
        built: ["/professional/software/speculators"],
      },
    };
    expect(problems("experience", role)).toEqual([]);
    expect(
      problems("experience", {
        ...role,
        facts: { ...role.facts, titles: [{ title: "CTO", when: "2024–2025" }] },
      }),
    ).toEqual([]);
    expect(
      problems("experience", { ...role, facts: { school: true, titles: ["BS"], bullets: ["x"] } }),
    ).toEqual(["the file: a school lists what was built there, not bullets"]);
    expect(problems("experience", { ...role, facts: { titles: [], built: ["nowhere"] } })).toEqual([
      "facts.titles: Too small: expected array to have >=1 items",
      "facts.built.0: an address, such as /professional/software/guidellm",
    ]);
  });

  test("a project needs a build, a design or code; plans may be a file by number", () => {
    const project = {
      title: "Stool",
      summary: "A stool.",
      date: 2024,
      tags: [],
      facts: { type: "woodworking", design: { plans: 2 } },
    };
    expect(problems("project", project)).toEqual([]);
    expect(problems("project", { ...project, facts: { type: "woodworking" } })).toEqual([
      "the file: a project needs a build, a design or code",
    ]);
  });

  test("a YouTube video is named by its id", () => {
    const project = {
      title: "Stool",
      summary: "A stool.",
      date: 2024,
      tags: [],
      facts: { type: "woodworking", design: { plans: 2 }, yt: " npcT5VO6YOA " },
    };
    expect(problems("project", project)).toEqual([]);
    expect(problems("project", { ...project, facts: { ...project.facts, yt: "abc" } })).toEqual([
      "facts.yt: a YouTube video's id: the 11 characters after v= in its address",
    ]);
  });

  test("a recipe, an experiment, an album and Home", () => {
    expect(
      problems("recipe", {
        title: "Burgers",
        date: 2024,
        facts: { course: "main", group: "beef" },
      }),
    ).toEqual([]);
    expect(
      problems("experiment", {
        title: "4-bit",
        date: "2026-11",
        facts: { status: "Done", question: "Q?", setup: "S." },
      }),
    ).toEqual([]);
    expect(
      problems("album", {
        title: "Antarctica",
        summary: "Penguins.",
        date: "2024-12-23",
        tags: ["photo"],
        facts: { region: "Polar", place: "The Peninsula", camera: "R8", editor: "Lightroom" },
        body: [{ text: "Words." }, { section: "Drake", from: "2024-12-24" }],
      }),
    ).toEqual([]);
    expect(problems("home", { title: "Mark Kurtz", body: [{ cards: ["/professional"] }] })).toEqual(
      [],
    );
    expect(problems("home", { title: "Mark Kurtz", date: 2024 })).toEqual([
      "date: a page of its own takes no date",
    ]);
  });

  test("a talk's picture is a file of its own by number, or a site picture by key", () => {
    expect(talkWith(2)).toEqual([]);
    expect(talkWith("home/01")).toEqual([]);
    expect(talkWith(0)).not.toEqual([]);
  });

  test("a post here is dated one day; a post elsewhere needs its link or archived", () => {
    const post = {
      title: "A post",
      date: "2025-06-20",
      facts: { section: "professional", sub: "software" },
    };
    expect(
      problems("post", {
        ...post,
        facts: { ...post.facts, "first ran": "[Medium](https://medium.com)" },
      }),
    ).toEqual([]);
    expect(problems("post", { ...post, date: "2025-06" })).toEqual([
      "date: one day, such as 2025-06-20",
    ]);
    expect(problems("post", { ...post, until: "2025-06-21" })).toEqual([
      "until: a post is dated one day: leave until out",
    ]);
    const elsewhere = {
      ...post,
      date: "2021-03",
      facts: { ...post.facts, source: "Medium", url: "https://medium.com/x" },
    };
    expect(problems("external", elsewhere)).toEqual([]);
    expect(problems("external", { ...elsewhere, until: "2025-06-21" })).toEqual([
      "until: a post is dated one day: leave until out",
    ]);
    expect(
      problems("external", { ...elsewhere, facts: { ...elsewhere.facts, url: undefined } }),
    ).toEqual([
      "the file: a post elsewhere needs a url, or archived: true (and no url) when no copy is online",
    ]);
  });
});

describe("dates no calendar has", { tags: ["sanity"] }, () => {
  const post = { title: "P", facts: { section: "professional", sub: "software" } };
  const elsewhere = { ...post, facts: { ...post.facts, source: "S", archived: true } };

  test("a post's day and a post elsewhere's month are held to the calendar", () => {
    for (const date of ["2025-02-31", "2025-13-40", "2023-02-29"])
      expect([date, problems("post", { ...post, date })]).toEqual([
        date,
        [expect.stringMatching(/^date: (?:one day|a day the calendar has)/)],
      ]);
    for (const date of ["2025-13", "2025-99-99", "2025-02-30"])
      expect([date, problems("external", { ...elsewhere, date })]).toEqual([
        date,
        [expect.stringMatching(/^date: a day/)],
      ]);
    expect(problems("external", { ...elsewhere, date: "2025-06" })).toEqual([]);
  });

  test("a Date that holds no time is a problem with the date, not a crash", () => {
    const nope = new Date("nope");
    expect(problems("post", { ...post, date: nope })).toEqual([expect.stringMatching(/^date: /)]);
    expect(problems("external", { ...elsewhere, date: nope })).toEqual([
      expect.stringMatching(/^date: /),
    ]);
    expect(
      problems("talk", {
        title: "T",
        date: nope,
        tags: ["talk"],
        facts: { venue: "V", org: "red-hat" },
      }),
    ).toEqual([expect.stringMatching(/^date: /)]);
  });
});

describe("kinds that share a rule", { tags: ["sanity"] }, () => {
  test("a recipe's video is a YouTube id, as a talk's and a project's is", () => {
    const recipe = { title: "Burgers", date: 2024, facts: { course: "main" } };
    expect(
      problems("recipe", { ...recipe, facts: { ...recipe.facts, video: "npcT5VO6YOA" } }),
    ).toEqual([]);
    expect(
      problems("recipe", { ...recipe, facts: { ...recipe.facts, video: "https://youtu.be/x" } }),
    ).toEqual(["facts.video: a YouTube video's id: the 11 characters after v= in its address"]);
  });

  test("a post whose source is written but empty is still a post here", () => {
    expect(kindAt("blog/posts/2023-03-a", { source: undefined })?.name).toBe("post");
  });

  test("an address takes one picture's number after its page, no more", () => {
    const folders = ["studio/albums/antarctica"];
    expect(folderOf("/studio/albums/antarctica/12", folders)).toBe("studio/albums/antarctica");
    expect(folderOf("/studio/albums/antarctica/1/2", folders)).toBeUndefined();
    expect(folderOf("/studio/albums/antarctica/1/2/3/4", folders)).toBeUndefined();
  });
});

describe("the pages of their own", { tags: ["sanity"] }, () => {
  const rows = [["a", "b"]];
  const pages: Record<string, Record<string, unknown>> = {
    about: {},
    "not found": {},
    "link expired": {},
    toolkit: { updated: "December 2026" },
    colophon: { faces: rows, swatches: rows, build: rows },
    privacy: { collected: rows },
    accessibility: {
      reviewed: "December 2026",
      target: "WCAG 2.2 AA",
      testing: ["By hand"],
      limitations: [],
      report: "Open an issue.",
      issue: "Report a problem",
    },
  };

  test.for(Object.entries(pages))(
    "%s reads with its own facts and takes no date",
    ([name, facts]) => {
      const page = { title: "T", ...(Object.keys(facts).length > 0 && { facts }) };
      expect(problems(name, page)).toEqual([]);
      expect(problems(name, { ...page, date: 2024 })).toEqual([
        "date: a page of its own takes no date",
      ]);
      expect(problems(name, { ...page, facts: { ...facts, extra: 1 } })).toEqual([
        'facts.extra: "extra" is not one of its keys',
      ]);
    },
  );

  test.for(Object.entries(pages).filter(([, facts]) => Object.keys(facts).length > 0))(
    "%s names a fact of its own that is missing",
    ([name, facts]) => {
      const [first, ...others] = Object.keys(facts);
      const page = { title: "T", facts: Object.fromEntries(others.map((k) => [k, facts[k]])) };
      expect(problems(name, page)).toEqual([expect.stringContaining(`facts.${first as string}: `)]);
    },
  );
});
