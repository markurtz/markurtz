// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's labels as Settings changes them: counted by the pages that use them, and renamed or
// merged across every page and filter value in one go.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as yaml from "../../../src/shared/yaml.ts";
import * as document from "../../../src/site/document.ts";
import { StaleError } from "../../../src/site/document.ts";
import { stampOf } from "../../../src/site/files.ts";
import { changeLabel, labelsIn } from "../../../src/site/labels.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

/** Whole-file writes to refuse, by the end of their path, and those made, in order. */
const whole = { refuse: "", holding: "", made: [] as string[] };

vi.mock("../../../src/shared/yaml.ts", async (real) => {
  const actual = await real<typeof yaml>();
  return {
    ...actual,
    writeWhole: (...args: Parameters<typeof actual.writeWhole>) => {
      whole.made.push(args[0]);
      if (whole.refuse && args[0].endsWith(whole.refuse) && String(args[1]).includes(whole.holding))
        throw new Error("disk full");
      return actual.writeWhole(...args);
    },
  };
});

/** Set to the number of a page write to refuse, counted from 1; and site.yaml as each page was written. */
const refuse = { at: 0, seen: 0, sites: [] as string[] };

vi.mock("../../../src/site/document.ts", async (real) => {
  const actual = await real<typeof document>();
  return {
    ...actual,
    writePage: (...args: Parameters<typeof actual.writePage>) => {
      refuse.seen += 1;
      refuse.sites.push(readFileSync(join(args[0], "site.yaml"), "utf8"));
      if (refuse.seen === refuse.at) throw new InputError("refused");
      return actual.writePage(...args);
    },
  };
});

const SITE = `labels:
  software:
    # What it is.
    kind: [library, tool]
  projects:
    tag: [furniture, storage, rig]
  recipes:
    group: { chicken: Chicken, beef: Beef }
  media:
    gear: [R8]
  spare:
    list: [a]
filters:
  software:
    kind: { name: Kind, values: { library: Libraries, tool: Tools } }
  project:
    tag: { name: Tag, values: [furniture, storage] }
  recipe:
    group: { name: Group, values: { chicken: Chicken dishes } }
`;

/** A content folder with a few pages that use labels. */
const content = (): string => {
  const at = scratch();
  writeFileSync(join(at, "site.yaml"), SITE);
  const page = (folder: string, text: string) => {
    mkdirSync(join(at, folder), { recursive: true });
    writeFileSync(join(at, folder, "page.yaml"), text);
  };
  page("", "title: Home\n");
  page("about", "");
  page("professional/software/a", "title: A\nfacts:\n  kind: tool\n");
  page("professional/software/b", "title: B\nfacts:\n  kind: library\n");
  page("lab/projects/bench", "title: Bench\ntags: [furniture, storage]\nfacts:\n  type: x\n");
  page("lab/recipes/stew", "title: Stew\nfacts:\n  group: beef\n");
  return at;
};

const read = (at: string, folder: string): string =>
  readFileSync(join(at, folder, "page.yaml"), "utf8");

describe("the site's labels", { tags: ["smoke"] }, () => {
  test("are listed with the pages that use each value, the media tags left to Pictures", () => {
    const { lists, stamp } = labelsIn(content());
    expect(stamp).toBe(stampOf(SITE));
    expect(lists.map((l) => l.list)).toEqual([
      "software.kind",
      "projects.tag",
      "recipes.group",
      "spare.list",
    ]);
    expect(lists[0]?.values).toEqual([
      { value: "library", words: "library", pages: ["/professional/software/b/"] },
      { value: "tool", words: "tool", pages: ["/professional/software/a/"] },
    ]);
    expect(lists[2]?.values.map((v) => [v.words, v.pages.length])).toEqual([
      ["Chicken", 0],
      ["Beef", 1],
    ]);
  });

  test("name the form field that takes each list, and read slugs as words", () => {
    const at = content();
    writeFileSync(
      join(at, "site.yaml"),
      `${SITE}  project:
    type: { name: Type, values: { one-pan: One pan } }
`.replace("  spare:\n    list: [a]\n", "  orgs: [red-hat, washu]\n  spare:\n    list: [a]\n"),
    );
    // An org whose experience page is gone reads as itself.
    mkdirSync(join(at, "professional/experience/red-hat"), { recursive: true });
    writeFileSync(join(at, "professional/experience/red-hat/page.yaml"), "title: Red Hat\n");
    writeFileSync(
      join(at, "site.yaml"),
      readFileSync(join(at, "site.yaml"), "utf8").replace(
        "tag: [furniture, storage, rig]",
        "tag: [furniture, storage, rig, one-pan]",
      ),
    );
    const { lists } = labelsIn(at);
    const of = (list: string) => lists.find((l) => l.list === list);
    expect(of("software.kind")?.field).toBeTruthy();
    expect(of("spare.list")).not.toHaveProperty("field");
    expect(of("orgs")?.values.map((v) => v.words)).toEqual(["Red Hat", "washu"]);
    // A slug a filter of a kind that takes it names reads as its words; other values as they are.
    expect(of("projects.tag")?.values.map((v) => v.words)).toEqual([
      "furniture",
      "storage",
      "rig",
      "One pan",
    ]);
  });

  test("are read with no site.yaml as none", () => {
    expect(labelsIn(scratch()).lists).toEqual([]);
  });
});

describe("a label renamed", { tags: ["smoke"] }, () => {
  test("changes its list, every page that uses it and the filter value that names it", () => {
    const at = content();
    const now = changeLabel(at, stampOf(SITE), "software.kind", { from: "tool", to: "utility" });
    expect(now.changed).toBe(1);
    expect(read(at, "professional/software/a")).toBe("title: A\nfacts:\n  kind: utility\n");
    const site = readFileSync(join(at, "site.yaml"), "utf8");
    expect(site).toContain("    # What it is.\n    kind: [library, utility]\n");
    expect(site).toContain("values: {library: Libraries, utility: Tools}");
    expect(now.lists[0]?.values.map((v) => v.value)).toEqual(["library", "utility"]);
  });

  test("keeps both values in site.yaml until every page has the new one", () => {
    const at = content();
    refuse.sites = [];
    changeLabel(at, stampOf(SITE), "software.kind", { from: "tool", to: "utility" });
    changeLabel(at, stampOf(readFileSync(join(at, "site.yaml"), "utf8")), "projects.tag", {
      from: "storage",
      to: "shelving",
    });
    // Cut short here, each page still names a label the site has, in its list and its filter.
    expect(refuse.sites).toHaveLength(2);
    expect(refuse.sites[0]).toContain("kind: [library, tool, utility]");
    expect(refuse.sites[0]).toContain("values: {library: Libraries, tool: Tools, utility: Tools}");
    expect(refuse.sites[1]).toContain("tag: [furniture, storage, shelving, rig]");
    const now = readFileSync(join(at, "site.yaml"), "utf8");
    expect(now).toContain("kind: [library, utility]");
    expect(now).toContain("values: {library: Libraries, utility: Tools}");
    expect(now).toContain("tag: [furniture, shelving, rig]");
  });

  test("into a value already there is merged into it, each page holding it once", () => {
    const at = content();
    const now = changeLabel(at, stampOf(SITE), "projects.tag", {
      from: "storage",
      to: "furniture",
    });
    expect(now.changed).toBe(1);
    expect(read(at, "lab/projects/bench")).toContain("tags: [furniture]\n");
    const site = readFileSync(join(at, "site.yaml"), "utf8");
    expect(site).toContain("tag: [furniture, rig]");
    expect(site).toContain("tag: {name: Tag, values: [furniture]}");
    const merged = changeLabel(at, stampOf(site), "software.kind", { from: "tool", to: "library" });
    expect(merged.lists[0]?.values).toEqual([
      {
        value: "library",
        words: "library",
        pages: ["/professional/software/a/", "/professional/software/b/"],
      },
    ]);
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toContain("values: {library: Libraries}");
  });

  test("keeps the words a list gives it", () => {
    const at = content();
    changeLabel(at, stampOf(SITE), "recipes.group", { from: "beef", to: "cattle" });
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toContain(
      "group: {chicken: Chicken, cattle: Beef}",
    );
    expect(read(at, "lab/recipes/stew")).toContain("group: cattle");
  });

  test("is refused with no new words, or for a value the list hasn't", () => {
    const at = content();
    const stamp = stampOf(SITE);
    expect(() => changeLabel(at, stamp, "software.kind", { from: "tool", to: " " })).toThrow(
      "give the label its new words",
    );
    expect(() => changeLabel(at, stamp, "software.kind", { from: "tool", to: "tool" })).toThrow(
      InputError,
    );
    expect(() => changeLabel(at, stamp, "software.kind", { from: "app", to: "x" })).toThrow(
      "software.kind has no app",
    );
  });
});

describe("a label added or taken out", { tags: ["smoke"] }, () => {
  test("is added to the end of its list, with its value as its words in a list that has words", () => {
    const at = content();
    changeLabel(at, stampOf(SITE), "software.kind", { add: " app " });
    const one = readFileSync(join(at, "site.yaml"), "utf8");
    expect(one).toContain("kind: [library, tool, app]");
    changeLabel(at, stampOf(one), "recipes.group", { add: "pork" });
    const two = readFileSync(join(at, "site.yaml"), "utf8");
    changeLabel(at, stampOf(two), "spare.list", { add: "b" });
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toContain("pork: pork");
    expect(() => changeLabel(at, "x", "software.kind", { add: "y" })).toThrow(StaleError);
  });

  test("is refused when it is there already or has no words", () => {
    const at = content();
    expect(() => changeLabel(at, stampOf(SITE), "software.kind", { add: "tool" })).toThrow(
      "software.kind has tool already",
    );
    expect(() => changeLabel(at, stampOf(SITE), "software.kind", { add: "" })).toThrow(
      "a label needs words",
    );
  });

  test("is taken out of its list and filters only while no page uses it", () => {
    const at = content();
    expect(() => changeLabel(at, stampOf(SITE), "software.kind", { drop: "tool" })).toThrow(
      "tool is on 1 page",
    );
    expect(() => changeLabel(at, stampOf(SITE), "projects.tag", { drop: "nope" })).toThrow(
      "projects.tag has no nope",
    );
    changeLabel(at, stampOf(SITE), "projects.tag", { drop: "rig" });
    const one = readFileSync(join(at, "site.yaml"), "utf8");
    expect(one).toContain("tag: [furniture, storage]");
    writeFileSync(join(at, "lab/projects/bench/page.yaml"), "title: Bench\nfacts:\n  type: x\n");
    writeFileSync(
      join(at, "professional/software/b/page.yaml"),
      "title: B\nfacts:\n  kind: tool\n",
    );
    changeLabel(at, stampOf(one), "software.kind", { drop: "library" });
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toContain("values: {tool: Tools}");
  });

  test("says how many pages still use it", () => {
    const at = content();
    writeFileSync(
      join(at, "professional/software/b/page.yaml"),
      "title: B\nfacts:\n  kind: tool\n",
    );
    expect(() => changeLabel(at, stampOf(SITE), "software.kind", { drop: "tool" })).toThrow(
      "tool is on 2 pages",
    );
  });
});

test(
  "a list site.yaml hasn't, or the media tags, can't be changed here",
  { tags: ["smoke"] },
  () => {
    const at = content();
    expect(() => changeLabel(at, stampOf(SITE), "nope.list", { add: "x" })).toThrow(
      "site.yaml has no list nope.list",
    );
    expect(() => changeLabel(at, stampOf(SITE), "media.gear", { add: "x" })).toThrow(InputError);
  },
);

describe("a label rename that fails midway", { tags: ["regression"] }, () => {
  test("puts back site.yaml and every page it wrote", () => {
    const at = content();
    mkdirSync(join(at, "lab/projects/stool"), { recursive: true });
    const stool = "title: Stool\ntags: [furniture]\nfacts:\n  type: x\n";
    writeFileSync(join(at, "lab/projects/stool/page.yaml"), stool);
    const bench = read(at, "lab/projects/bench");
    Object.assign(refuse, { at: 2, seen: 0 });
    expect(() =>
      changeLabel(at, stampOf(SITE), "projects.tag", { from: "furniture", to: "wood" }),
    ).toThrow("refused");
    Object.assign(refuse, { at: 0, seen: 0 });
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toBe(SITE);
    expect(read(at, "lab/projects/bench")).toBe(bench);
    expect(read(at, "lab/projects/stool")).toBe(stool);
  });
});

describe("a label rename whose putting back fails too", { tags: ["regression"] }, () => {
  afterEach(() => {
    Object.assign(refuse, { at: 0, seen: 0 });
    Object.assign(whole, { refuse: "", holding: "", made: [] });
  });

  test("still puts back site.yaml when a page can't be put back, and tells the first refusal", () => {
    const at = content();
    mkdirSync(join(at, "lab/projects/stool"), { recursive: true });
    writeFileSync(
      join(at, "lab/projects/stool/page.yaml"),
      "title: Stool\ntags: [furniture]\nfacts:\n  type: x\n",
    );
    Object.assign(refuse, { at: 2, seen: 0 });
    // A page is refused only when it is put back: only then is it written with its old tag.
    Object.assign(whole, { refuse: "page.yaml", holding: "furniture" });
    expect(() =>
      changeLabel(at, stampOf(SITE), "projects.tag", { from: "furniture", to: "wood" }),
    ).toThrow("refused");
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toBe(SITE);
  });

  test("puts back the pages and site.yaml when taking the old value out is refused", () => {
    const at = content();
    const bench = read(at, "lab/projects/bench");
    // Only the last write of site.yaml has the new value alone.
    Object.assign(whole, { refuse: "site.yaml", holding: "tag: [wood, storage, rig]" });
    expect(() =>
      changeLabel(at, stampOf(SITE), "projects.tag", { from: "furniture", to: "wood" }),
    ).toThrow("disk full");
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toBe(SITE);
    expect(read(at, "lab/projects/bench")).toBe(bench);
  });

  test("leaves site.yaml alone when its own write is the one refused", () => {
    const at = content();
    whole.refuse = "site.yaml";
    expect(() =>
      changeLabel(at, stampOf(SITE), "projects.tag", { from: "furniture", to: "wood" }),
    ).toThrow("disk full");
    expect(whole.made.filter((f) => f.endsWith("site.yaml"))).toHaveLength(1);
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toBe(SITE);
  });
});

describe("an organization", { tags: ["regression"] }, () => {
  test("isn't renamed while a role's folder is named by it; one with no role is", () => {
    const at = scratch();
    writeFileSync(join(at, "site.yaml"), "labels:\n  orgs: [red-hat, personal]\n");
    mkdirSync(join(at, "professional/experience/red-hat"), { recursive: true });
    writeFileSync(
      join(at, "professional/experience/red-hat/page.yaml"),
      "title: Red Hat\nfacts:\n  org: red-hat\n",
    );
    const stamp = stampOf(readFileSync(join(at, "site.yaml"), "utf8"));
    expect(() => changeLabel(at, stamp, "orgs", { from: "red-hat", to: "redhat" })).toThrow(
      "red-hat is the folder of a role on Experience, which other pages name it by",
    );
    expect(changeLabel(at, stamp, "orgs", { from: "personal", to: "own" }).changed).toBe(0);
  });
});
