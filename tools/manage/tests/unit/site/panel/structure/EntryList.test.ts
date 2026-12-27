// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A list page's entries in the panel: how they sort and filter, their years and labels, and the
// names of the roles "Written at" offers.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { readSite } from "@markurtz/content/site";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Entry } from "../../../../../src/site/entries.ts";
import { siteWithOrgs } from "../../../../../src/site/panel/fields/orgs.ts";
import type { FieldSpec } from "../../../../../src/site/panel/fields/spec.ts";
import * as api from "../../../../../src/site/panel/structure/api.ts";
import { EntryList } from "../../../../../src/site/panel/structure/EntryList.tsx";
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
const ORG: FieldSpec = { ...KIND, id: "org", path: ["facts", "org"], labels: "orgs" };

/** The settings, as the tool reads them: the words of the projects' kinds. */
const RAW = { labels: { software: { kind: { library: "Libraries", tool: "Tools" } } } };

/** Draws a list over some entries. */
const draw = async (list: readonly Entry[], kinds: readonly string[] = ["software"]) => {
  cleanup();
  sessionStorage.clear();
  vi.stubGlobal("fetch", async () => Response.json({ raw: RAW, stamp: "s1" }));
  vi.mocked(api.readEntries).mockResolvedValue({ kinds: [...kinds], entries: [...list] });
  render(createElement(EntryList, { kinds, go: () => undefined }));
  return screen.findByRole("list");
};

/** The entries it shows with a choice made in a menu, each by its title's one letter. */
const shown = async (list: readonly Entry[], menu: "Filter" | "Sort", choice: string) => {
  const drawn = await draw(list);
  if (choice) await screen.findByRole("option", { name: choice });
  const box = screen.getByRole<HTMLSelectElement>("combobox", { name: menu });
  const value = [...box.options].find((o) => o.textContent === choice)?.value ?? "";
  fireEvent.change(box, { target: { value } });
  return within(drawn)
    .queryAllByRole("listitem")
    .map((item) => item.textContent?.[0]);
};

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("a list's entries", { tags: ["smoke"] }, () => {
  test("sort by date either way, an entry with no date last; by title; else as read", async () => {
    const [a, b] = [entry("a", { date: "2020" }), entry("b")];
    const list = [a, b, entry("c", { date: "2024-05" })];
    expect(await shown(list, "Sort", "Newest")).toEqual(["c", "a", "b"]);
    expect(await shown(list, "Sort", "Oldest")).toEqual(["a", "c", "b"]);
    expect(await shown([b, a], "Sort", "Oldest")).toEqual(["a", "b"]);
    expect(await shown([b, a], "Sort", "A to Z")).toEqual(["a", "b"]);
    expect(await shown([b, a], "Sort", "Pinned, then newest")).toEqual(["b", "a"]);
  });

  test("filter to drafts, pinned, how they stand, or one value of a column", async () => {
    const list = [
      entry("a", { draft: true, facts: { kind: "tool" } }),
      entry("b", { pin: true, facts: { kind: "library" } }),
      entry("c", { state: "to check" }),
    ];
    expect(await shown(list, "Filter", "Draft")).toEqual(["a"]);
    expect(await shown(list, "Filter", "Pinned")).toEqual(["b"]);
    expect(await shown(list, "Filter", "Libraries")).toEqual(["b"]);
    expect(await shown(list, "Filter", "To check")).toEqual(["c"]);
    expect(await shown(list, "Filter", "Everything")).toEqual(["a", "b", "c"]);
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
  const ORGS = { labels: { orgs: ["red-hat", "personal"] } };

  test("words for the orgs list from each role's entry; settings with no such list as they are", async () => {
    vi.mocked(api.readEntries).mockResolvedValue({
      kinds: ["experience"],
      entries: [entry("professional/experience/red-hat", { title: "Red Hat" })],
    });
    const site = await siteWithOrgs(ORGS);
    expect(site.labels.get("orgs")?.words).toEqual({ "red-hat": "Red Hat", personal: "Personal" });
    expect(await siteWithOrgs({ labels: {} })).toEqual(readSite({ labels: {} }));
  });
});

/** The name of the list of some kinds. */
const named = async (...kinds: string[]) => (await draw([], kinds)).getAttribute("aria-label");

describe("a list's name, for a screen reader", { tags: ["sanity"] }, () => {
  test("is its kinds' labels, each said once, never a kind's id", async () => {
    expect(await named("software")).toBe("Projects");
    expect(await named("post", "post")).toBe("Posts");
    expect(await named("talk", "post")).toBe("Talks, Posts");
    // A kind the site doesn't know is named as written.
    expect(await named("mystery")).toBe("mystery");
  });
});
