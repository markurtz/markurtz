// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which page document an address of the site shows, and the address a page's folder is shown at.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { pageFileOf, pageFolders, pathOf, readPage, shownAt } from "../../../src/site/document.ts";

/** A content folder with a page.yaml in each of these folders. */
const content = mkdtempSync(join(tmpdir(), "manage-pages-"));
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
  mkdirSync(join(content, folder), { recursive: true });
  writeFileSync(join(content, pageFileOf(folder)), `title: ${folder || "Home"}\n`);
}
afterAll(() => rmSync(content, { recursive: true, force: true }));

/** The folder of the page an address shows, or none. */
const folderAt = (address: string): string | undefined => {
  const page = readPage(content, address);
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
    expect(pageFolders(content)).not.toContain("blog/posts/_example");
    expect(pageFolders(join(content, "nowhere"))).toEqual([]);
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
    for (const folder of pageFolders(content)) expect(folderAt(shownAt(folder))).toBe(folder);
    expect(shownAt("")).toBe("/");
    expect(shownAt("blog/posts/2023-03-state-of-ml")).toBe("/blog/state-of-ml/");
  });

  test("a page's document is page.yaml in its folder", () => {
    expect(pageFileOf("")).toBe("page.yaml");
    expect(pageFileOf("about")).toBe("about/page.yaml");
  });
});
