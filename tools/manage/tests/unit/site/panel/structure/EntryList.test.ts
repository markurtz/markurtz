// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A list page's entries in the panel: how they sort and filter, the line over an entry's card,
// its years and labels, and the names of the roles "Written at" offers.
import { readSite } from "@markurtz/content/site";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Entry } from "../../../../../src/site/entries.ts";
import { forgetOrgWords, siteWithOrgs } from "../../../../../src/site/panel/fields/orgs.ts";
import type { FieldSpec } from "../../../../../src/site/panel/fields/spec.ts";
import * as api from "../../../../../src/site/panel/structure/api.ts";
import {
  filterEntries,
  listLabel,
  sortEntries,
} from "../../../../../src/site/panel/structure/EntryList.tsx";
import { metaOf } from "../../../../../src/site/panel/structure/EntryScreen.tsx";
import { isShort, labelWords, yearsOf } from "../../../../../src/site/panel/structure/Table.tsx";

vi.mock("../../../../../src/site/panel/structure/api.ts", async (real) => ({
  ...(await real<typeof api>()),
  readEntries: vi.fn<typeof api.readEntries>(),
}));

const entry = (folder: string, more: Partial<Entry> = {}): Entry => ({
  folder,
  address: `/${folder}`,
  path: `/${folder}`,
  kind: "software",
  title: folder,
  page: false,
  stamp: "s1",
  facts: {},
  ...more,
});

const folders = (l: readonly Entry[]): string[] => l.map((e) => e.folder);

/** A spec with no choices of its own. */
const bare = (spec: FieldSpec): FieldSpec => {
  const { choices, ...rest } = spec;
  return choices ? rest : spec;
};

const KIND: FieldSpec = {
  id: "kind",
  path: ["facts", "kind"],
  label: "Kind",
  type: "label",
  required: true,
  choices: [
    { value: "library", words: "Libraries" },
    { value: "tool", words: "Tools" },
  ],
};
const OLD: FieldSpec = {
  id: "old",
  path: ["facts", "old"],
  label: "Archived",
  type: "switch",
  required: false,
};
const ORG: FieldSpec = { ...KIND, id: "org", path: ["facts", "org"], labels: "orgs" };

afterEach(() => {
  vi.resetAllMocks();
  forgetOrgWords();
});

describe("a list's entries", { tags: ["smoke"] }, () => {
  test("sort by date either way, an entry with no date last; by title; else as read", () => {
    const list = [entry("a", { date: "2020" }), entry("b"), entry("c", { date: "2024-05" })];
    expect(folders(sortEntries(list, "newest"))).toEqual(["c", "a", "b"]);
    expect(folders(sortEntries(list, "oldest"))).toEqual(["a", "c", "b"]);
    expect(folders(sortEntries([list[1] as Entry, list[0] as Entry], "oldest"))).toEqual([
      "a",
      "b",
    ]);
    expect(folders(sortEntries(list, "site"))).toEqual(["a", "b", "c"]);
  });

  test("filter to drafts, pinned, or one value of a column", () => {
    const list = [
      entry("a", { draft: true, facts: { kind: "tool" } }),
      entry("b", { pin: true, facts: { kind: "library" } }),
      entry("c"),
    ];
    expect(filterEntries(list, "draft", [KIND]).map((e) => e.folder)).toEqual(["a"]);
    expect(filterEntries(list, "pinned", [KIND]).map((e) => e.folder)).toEqual(["b"]);
    expect(filterEntries(list, "kind=library", [KIND]).map((e) => e.folder)).toEqual(["b"]);
    expect(filterEntries(list, "gone=x", [KIND])).toEqual([]);
    const stood = [entry("d", { state: "to check" }), entry("e", { state: "ready" })];
    expect(filterEntries(stood, "state:to check", [KIND]).map((e) => e.folder)).toEqual(["d"]);
    expect(filterEntries(list, "", [KIND])).toHaveLength(3);
  });

  test("the card's line: short labels and switches on, in words, then its years", () => {
    expect(
      metaOf({ facts: { kind: "tool", old: true }, date: 2019, until: 2022 }, [KIND, OLD]),
    ).toEqual(["Tools", "Archived", "2019 to 2022"]);
    expect(metaOf({ facts: { kind: "other", old: false }, date: "2021-03" }, [KIND, OLD])).toEqual([
      "other",
      "2021",
    ]);
    expect(metaOf({}, [KIND])).toEqual([]);
  });

  test("years, labels and which facts make columns", () => {
    expect(yearsOf(2020, 2020)).toBe("2020");
    expect(yearsOf(undefined, 2020)).toBeUndefined();
    expect(yearsOf("", undefined)).toBeUndefined();
    expect(labelWords(KIND, "tool")).toBe("Tools");
    expect(labelWords(KIND, "")).toBe("");
    expect(labelWords(bare(KIND), "x")).toBe("x");
    expect(isShort(KIND)).toBe(true);
    expect(isShort(ORG)).toBe(false);
    expect(isShort(bare(KIND))).toBe(false);
  });
});

describe("the roles' names", { tags: ["smoke"] }, () => {
  const RAW = { labels: { orgs: ["red-hat", "personal"] } };

  test("words for the orgs list from each role's entry; settings with no such list as they are", async () => {
    vi.mocked(api.readEntries).mockResolvedValue({
      kinds: ["experience"],
      entries: [entry("professional/experience/red-hat", { title: "Red Hat" })],
    });
    const site = await siteWithOrgs(RAW);
    expect(site.labels.get("orgs")?.words).toEqual({ "red-hat": "Red Hat", personal: "Personal" });
    expect(await siteWithOrgs({ labels: {} })).toEqual(readSite({ labels: {} }));
  });
});

describe("a list's name, for a screen reader", { tags: ["sanity"] }, () => {
  test("is its kinds' labels, each said once, never a kind's id", () => {
    expect(listLabel(["software"])).toBe("Projects");
    expect(listLabel(["post", "post"])).toBe("Posts");
    expect(listLabel(["talk", "post"])).toBe("Talks, Posts");
    // A kind the site doesn't know is named as written.
    expect(listLabel(["mystery"])).toBe("mystery");
  });
});
