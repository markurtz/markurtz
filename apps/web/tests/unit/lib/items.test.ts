// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Each kind of record as a list item: its card, the words search matches and its filter values.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  content,
  labProjects,
  labels,
  recipes,
  type Post,
  type Recipe,
} from "../../../src/lib/content";
import {
  BLOG_LISTS,
  blogListPath,
  postsIn,
  roleFilters,
  wordsOf,
  hasRecipePhoto,
  postItems,
  recipeArt,
  recipeItems,
  researchItems,
  softwareItems,
  studioItems,
  talkItems,
  projectItems,
  planArt,
  projectArt,
  talkArt,
} from "../../../src/lib/items";
import { ownPicture, placeholder, projectSet } from "../../../src/lib/card-art";
import { buildPost, buildProject, buildRepo } from "../../helpers/builders";
import { repoName, yearOf } from "../../../src/lib/entries";

describe("softwareItems", { tags: ["sanity"] }, () => {
  test("one item per repo; a closed one is also not public, under its own year", () => {
    const items = softwareItems();
    expect(items).toHaveLength(content.software.length);
    content.software.forEach((r, i) => {
      expect(items[i]?.facets["kind"]).toEqual(r.closed ? [r.kind, "not-public"] : [r.kind]);
      expect(items[i]?.text).toContain(repoName(r).name);
      expect(items[i]?.time).toBeUndefined();
      expect(items[i]?.year).toBe(yearOf(r.date));
      expect(items[i]?.own?.label).toMatch(/stars$/);
    });
  });
});

/** A repository with this many stars, as its page file reads. */
const starred = (id: string, stars: number) => {
  const { id: _, ...data } = buildRepo({ title: id, repo: `someone/${id}`, stars });
  return { id, data };
};

describe("places under a list's own sort, wordsOf and roleFilters", { tags: ["sanity"] }, () => {
  test("a count falls in the highest band it reaches, most first; under every band it is fewer", async () => {
    const { withRecords } = await import("../../helpers/content");
    const items = await withRecords(
      { software: [starred("many", 12_400), starred("some", 1000), starred("few", 3)] },
      () => import("../../../src/lib/items"),
    );
    const own = (name: string) => items.softwareItems().find((i) => i.name === name)?.own;
    expect(own("many")).toEqual({ group: 10_000, label: "10k+ stars", rank: -12_400 });
    expect(own("some")).toEqual({ group: 1000, label: "1k+ stars", rank: -1000 });
    expect(own("few")).toEqual({ group: 0, label: "Under 100 stars", rank: -3 });
  });

  test("a fixed list puts its first value highest; a value it lacks goes last, under its own name", () => {
    const own = postItems(
      ["podcast", "panel", "talk"].map((sub) => buildPost({ sub } as Partial<Post>)),
      { talk: "Talks", podcast: "Podcasts" },
    ).map((i) => i.own);
    expect(own).toEqual([
      { group: 1, label: "Podcasts", rank: 0 },
      { group: 0, label: "panel", rank: 1 },
      { group: 2, label: "Talks", rank: 2 },
    ]);
  });

  test("a param's words come from the filter rows; roles name their organization, or my own work", () => {
    expect(
      wordsOf(
        [
          ["kind", "talk", "Talks"],
          ["slides", "with-slides", "With slides"],
        ],
        "kind",
      ),
    ).toEqual({ talk: "Talks" });
    const [nm, own] = roleFilters(["neural-magic", "personal", "neural-magic"]);
    expect(nm).toEqual(["role", "neural-magic", "Neural Magic"]);
    expect(own?.[2]).toBe("On my own");
  });
});

describe("researchItems", { tags: ["sanity"] }, () => {
  test("each entry's kind facet and its citation band", () => {
    const items = researchItems();
    const kinds = new Set(items.flatMap((i) => i.facets["kind"] ?? []));
    for (const kind of kinds)
      expect(["patent", "report", "preprint", "conference"]).toContain(kind);
    for (const i of items) expect(i.own?.label).toMatch(/citations$/);
  });

  test.each([
    [{ kind: "Patent", venue: "Granted patent" }, "patent"],
    [{ kind: "Report", venue: "WPI" }, "report"],
    [{ kind: "Paper", venue: "arXiv" }, "preprint"],
    [{ kind: "Paper", venue: "ICML 2020" }, "conference"],
  ])("%j is a %s", async (fields, kind) => {
    const { withRecords } = await import("../../helpers/content");
    const items = await withRecords(
      {
        research: [
          {
            id: "extra",
            title: "Extra",
            authors: "M. Kurtz",
            date: "2020",
            tags: [],
            org: "red-hat",
            order: 9001,
            ...fields,
          },
        ],
      },
      () => import("../../../src/lib/items"),
    );
    const item = items.researchItems().find((i) => i.text.startsWith("Extra"));
    expect(item?.facets["kind"]).toEqual([kind]);
  });
});

/** The Plans filter's value for a project with a design part. */
const plansOf = (design: Partial<Parameters<typeof buildProject>[0]>): unknown =>
  projectItems([buildProject({ sub: "designs", views: ["designs"], ...design })])[0]?.facets[
    "plans"
  ];

describe("the Plans filter", { tags: ["sanity"] }, () => {
  test.each([
    ["a link to its plans", { plans: "https://plans.example/bench" }],
    ["files elsewhere", { files: "https://files.example/bench" }],
  ])("a project with %s is With plans", (_name, design) => {
    expect(plansOf(design)).toEqual(["with-plans"]);
  });

  test.each([
    ["plans still to come", { plans: "soon" }],
    ["a design and no plans", {}],
  ])("a project with %s is not", (_name, design) => {
    expect(plansOf(design)).toBeUndefined();
  });
});

describe("talkItems, projectItems and studioItems", { tags: ["sanity"] }, () => {
  test("one item each, with their filter values", () => {
    expect(talkItems().map((i) => i.facets["role"])).toEqual(content.talks.map((k) => [k.org]));
    const projects = projectItems();
    expect(projects.every((i) => (i.facets["status"]?.length ?? 0) === 1)).toBe(true);
    expect(projectItems([])).toEqual([]);
    expect(studioItems().map((i) => i.facets["region"])).toEqual(
      content.studio.map((s) => [s.region]),
    );
    const region = content.studio[0]?.region ?? "";
    expect(studioItems(content.studio, { [region]: region })[0]?.own?.group).toBe(1);
  });

  test("a project with no badge is Done, as its page says; one still being made is In the works under time", () => {
    const w = content.projects.find((p) => !p.badge) as (typeof content.projects)[number];
    expect(projectItems([w])[0]?.facets["status"]).toEqual(["Done"]);
    expect(projectItems([w])[0]?.time).toBeUndefined();
    const [made] = projectItems([{ ...w, badge: "In progress" }], {}, "In the works");
    expect(made?.time).toEqual({ group: 9999, label: "In the works" });
  });
});

describe("postItems", { tags: ["sanity"] }, () => {
  test("a post's words, year and topic", () => {
    const [hosted, external] = postItems(
      [
        buildPost({
          hosted: true,
          slug: "a",
          url: undefined,
          source: undefined,
          date: "2026-01-05",
        }),
        buildPost({ source: "Medium" }),
      ],
      { software: "Software" },
    );
    expect(hosted?.text).toBe("A post professional software ");
    expect(hosted?.year).toBe(2026);
    expect(external?.text).toContain("Medium");
    expect(hosted?.own).toEqual({ group: 1, label: "Software", rank: 0 });
    expect(postItems()).toHaveLength(content.posts.length);
  });
});

/** A course's drawings in turn, on this many of its recipes with no photo. */
const drawn = (course: string, n: number): (string | undefined)[] => {
  const [some] = recipes as [Recipe];
  const list = Array.from({ length: n }, (_, i) => ({
    ...some,
    slug: `r${i}`,
    course,
    group: undefined,
    image: undefined,
  }));
  const art = recipeArt(list, [course]);
  return list.map((r) => art.get(r.slug));
};

describe("recipe cards without a photo", { tags: ["sanity"] }, () => {
  const courses = labels.recipes.course;
  const groups = labels.recipes.group;
  const photo = content.media.images.find((m) => !m.placeholder)?.key as string;

  test("a placeholder isn't a photo; an uploaded photo is", () => {
    const [r] = recipes;
    expect(hasRecipePhoto({ image: r?.image })).toBe(false);
    expect(hasRecipePhoto({ image: photo })).toBe(true);
    expect(hasRecipePhoto({ image: undefined })).toBe(false);
  });

  test("each course takes its own three drawings in turn, in the order the cards sit", () => {
    const art = recipeArt(recipes, courses, groups);
    const order = recipes.toSorted(
      (a, b) =>
        courses.indexOf(a.course) - courses.indexOf(b.course) ||
        (a.group ? groups.indexOf(a.group) : -1) - (b.group ? groups.indexOf(b.group) : -1),
    );
    const turn = new Map<string, number>();
    expect(order.map((r) => art.get(r.slug))).toEqual(
      order.map((r) => {
        const n = turn.get(r.course) ?? 0;
        turn.set(r.course, n + 1);
        return drawn(r.course, 3)[n % 3];
      }),
    );
  });

  test("every course has three drawings that ship; a course with none takes the mains'", () => {
    for (const course of courses) {
      const four = drawn(course, 4);
      expect(new Set(four).size).toBe(3);
      expect(four[3]).toBe(four[0]);
    }
    const all = courses.flatMap((course) => drawn(course, 3));
    // No two courses share one.
    expect(new Set(all).size).toBe(courses.length * 3);
    for (const k of all)
      expect([
        existsSync(`src/scripts/art/subj/art-${k}.js`),
        existsSync(`src/assets/art/covers/${k}.svg`),
      ]).toEqual([true, true]);
    expect(drawn("brunch", 3)).toEqual(drawn("main", 3));
  });

  test("a recipe with its own photo shows it, and the next card takes its turn", () => {
    const [a, b] = recipes as [Recipe, Recipe];
    const list = [
      { ...a, course: "side", image: photo },
      { ...b, course: "side" },
    ];
    expect(recipeArt(list, courses).has(a.slug)).toBe(false);
    const items = recipeItems(list, courses, groups);
    expect(items.map((i) => (i.card as { art?: string }).art)).toEqual([undefined, "sd-sheet"]);
  });
});

/** Whether Lab lists a project first, in the works. */
const works = (w: { badge?: string | undefined }): number =>
  ["In progress", "Coming soon"].includes(w.badge ?? "") ? 1 : 0;

describe("card drawings for talks and projects", { tags: ["sanity"] }, () => {
  test("talks with no recording or picture take the talk drawings in turn", () => {
    const bare = content.talks.filter((k) => !k.yt && !k.img);
    expect(bare.map((k) => talkArt(k.id))).toEqual(bare.map((_, i) => placeholder("talk", i)));
    expect(talkArt("not-a-talk")).toBe("talk-podium");
  });

  test("projects with no photo take their type's drawings in turn, in the order Lab lists them", () => {
    for (const type of labels.projects.type) {
      const bare = labProjects()
        .filter((w) => !ownPicture(w.img) && w.type === type)
        .toSorted((a, b) => works(b) - works(a) || b.year - a.year);
      expect(bare.map((w) => projectArt(w))).toEqual(
        bare.map((_, i) => placeholder(projectSet(type), i)),
      );
    }
    expect(projectArt({ slug: "not-a-project", type: "electronics" })).toBe("el-board");
  });

  test("project pages with no photo take the plan drawings in turn, in the order Lab lists them", () => {
    const bare = labProjects().filter((w) => !ownPicture(w.img));
    expect(bare.map((w) => planArt(w.slug))).toEqual(bare.map((_, i) => placeholder("plan", i)));
    expect(planArt("not-a-project")).toBe("proj-plan");
  });
});

describe("Blog's lists", { tags: ["sanity"] }, () => {
  test("a post is in Posts unless it names another list", () => {
    const posts = [
      { title: "a", list: "explainers" },
      { title: "b" },
      { title: "c", list: "notes" },
    ] as unknown as Post[];
    expect(BLOG_LISTS.map((l) => postsIn(l, posts).map((p) => p.title))).toEqual([
      ["b"],
      ["a"],
      ["c"],
    ]);
  });

  test("Posts is at blog/, the others under it, and every real post is in Posts for now", () => {
    expect(BLOG_LISTS.map(blogListPath)).toEqual(["blog/", "blog/explainers/", "blog/notes/"]);
    expect(postsIn("posts")).toHaveLength(content.posts.length);
  });
});
