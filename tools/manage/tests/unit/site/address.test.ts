// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which page document an address of the site shows, and the address a page's folder is shown at.
import { describe, expect, test } from "vitest";
import { addressOf, folderOf, pageFileOf, pathOf } from "../../../src/site/address.ts";

describe("an address's page", { tags: ["smoke"] }, () => {
  test.each([
    ["/", ""],
    ["/lab/projects/coffee-table/", "lab/projects/coffee-table"],
    ["/professional/software", "professional/software"],
    ["/about/?x=1#top", "about"],
    ["http://127.0.0.1:5180/toolkit/", "toolkit"],
    ["/blog/2023-03-state-of-ml/", "blog/posts/2023-03-state-of-ml"],
    ["/blog/explainers/", "blog/explainers"],
    ["/blog/notes/", "blog/notes"],
    ["/studio/clients/", "clients"],
    ["/studio/clients/terms/", "client-terms"],
    ["/studio/albums/antarctica/", "studio/albums/antarctica"],
    ["/studio/albums/antarctica/12/", "studio/albums/antarctica"],
    ["/%C3%BCber/", "über"],
  ])("%s is the page in %j", (address, folder) => {
    expect(folderOf(address)).toBe(folder);
  });

  test("an address that climbs out, names a hidden part or can't be read is no page", () => {
    // The address is read as the browser reads it: a dot-dot stays inside the site.
    expect(folderOf("/a/%2e%2e/b/")).toBe("b");
    expect(folderOf("/../../etc/")).toBe("etc");
    expect(pathOf("/.git/config")).toBeUndefined();
    expect(folderOf("/x/.env/")).toBeUndefined();
    expect(folderOf("/a%5Cb/")).toBeUndefined();
    expect(folderOf("/%E0%A4%A/")).toBeUndefined();
  });

  test("a folder's address is the way back", () => {
    for (const folder of [
      "",
      "lab/projects/coffee-table",
      "blog/posts/2023-03-state-of-ml",
      "blog/explainers",
      "clients",
      "client-terms",
    ])
      expect(folderOf(addressOf(folder))).toBe(folder);
    expect(addressOf("")).toBe("/");
    expect(addressOf("blog/posts")).toBe("/blog/posts/");
  });

  test("a page's document is page.yaml in its folder", () => {
    expect(pageFileOf("")).toBe("page.yaml");
    expect(pageFileOf("about")).toBe("about/page.yaml");
  });
});
