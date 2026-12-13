// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import {
  SEARCH_GROUPS,
  hasSearch,
  searchGroup,
  searchWords,
  searchable,
} from "../../../src/lib/search";
import { cspKindOf } from "../../../src/lib/layout";

describe("searchable", { tags: ["sanity"] }, () => {
  test.each([
    "about/",
    "lab/recipes/",
    "lab/recipes/weeknight-chili/",
    "lab/projects/dining-table/",
    "professional/research/",
    "blog/",
    "studio/",
    "studio/antarctica/",
    "studio/places/iceland/",
    "studio/map/",
  ])("covers the public page %s", (path) => {
    expect(searchable(path)).toBe(true);
  });

  test.each([
    ["home, which only points at the sections", ""],
    ["a photo's own page", "studio/antarctica/1/"],
    ["a photo's own page past the ninth", "studio/iceland-2025/12/"],
    ["an album's film page", "studio/antarctica/film/"],
    ["the client portal", "clients/"],
    ["a page inside the client portal", "clients/sample/"],
    ["the client portal under Studio", "studio/clients/"],
    ["a gallery under Studio's client portal", "studio/clients/sample/"],
    ["a shared link", "s/"],
    ["a shared link's page", "s/abc/"],
    ["a photo's embed", "embed/studio/antarctica/1/"],
  ])("leaves out %s (%s)", (_, path) => {
    expect(searchable(path)).toBe(false);
  });

  test("leaves out any page kept out of search engines", () => {
    expect(searchable("about/", true)).toBe(false);
    expect(searchable("link-expired/", true)).toBe(false);
  });
});

describe("searchable edge cases", { tags: ["regression"] }, () => {
  test.each([
    ["an album whose name starts with digits", "studio/2024-iceland/"],
    ["a page whose name only starts like the portal", "clientsx/"],
    ["a page whose name only starts like a shared link", "studio/s/"],
  ])("covers %s (%s)", (_, path) => {
    expect(searchable(path)).toBe(true);
  });
});

describe("searchGroup", { tags: ["sanity"] }, () => {
  test.each([
    ["professional/", "professional"],
    ["professional/speaking/", "professional"],
    ["lab/recipes/chimichurri/", "lab"],
    ["studio/places/iceland/", "studio"],
    ["blog/", "blog"],
    ["blog/some-post/", "blog"],
    ["about/", "site"],
    ["toolkit/", "site"],
    ["404.html", "site"],
    ["", "site"],
  ] as const)("puts %s under %s", (path, group) => {
    expect(searchGroup(path)).toBe(group);
  });

  test("every group it gives is one the pop-up shows", () => {
    for (const path of ["professional/", "lab/", "studio/", "blog/", "colophon/", "x/y/"])
      expect(SEARCH_GROUPS).toContain(searchGroup(path));
  });

  test("the groups run Professional, Lab, Studio, posts, then the rest of the site", () => {
    expect(SEARCH_GROUPS).toEqual(["professional", "lab", "studio", "blog", "site"]);
  });
});

describe("hasSearch", { tags: ["sanity"] }, () => {
  test.each(["", "about/", "404.html", "link-expired/", "studio/antarctica/1/"])(
    "shows the button on %s",
    (path) => {
      expect(hasSearch(path)).toBe(true);
    },
  );

  test.each(["clients/", "clients/sample/", "studio/clients/", "s/", "s/abc/"])(
    "hides it on the private page %s",
    (path) => {
      expect(hasSearch(path)).toBe(false);
    },
  );
});

describe("searchWords", { tags: ["sanity"] }, () => {
  test("names the attribute Pagefind reads and holds the words", () => {
    expect(searchWords(["furniture", "time-lapse"])).toEqual({
      "data-pagefind-index-attrs": "data-search-words",
      "data-search-words": "furniture, time-lapse",
    });
  });

  test.each([[[]], [[""]], [["  "]]])("adds nothing for no words: %j", (words) => {
    expect(searchWords(words)).toEqual({});
  });
});

describe("hasSearch and the page's policy", { tags: ["sanity"] }, () => {
  // The search script can't load the policy's module, so the two keep their own lists of private
  // pages: a page with the search button must be sent the policy that lets it run.
  test.each([
    "",
    "about/",
    "studio/",
    "studio/antarctica/",
    "clients/",
    "clients/sample/",
    "studio/clients/",
    "studio/clients/sample/",
    "s/",
    "s/abc/",
  ])("agree on %s", (path) => {
    expect(hasSearch(path)).toBe(cspKindOf(path) === "public");
  });
});
