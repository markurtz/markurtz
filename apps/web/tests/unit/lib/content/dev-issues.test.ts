// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dev server's content problems, each held for the page it costs.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  byPage,
  issueAt,
  pageOfFolder,
  reportByPage,
  setIssues,
} from "../../../../src/lib/content/dev-issues";
import { ContentError } from "../../../../src/lib/content/load";

afterEach(() => {
  setIssues("one", new Map());
  setIssues("two", new Map());
});

describe("dev issues", { tags: ["sanity"] }, () => {
  test("a page's problem is found with or without its last slash, from any source, until replaced", () => {
    const a = new ContentError("f", ["x"]);
    const home = new ContentError("g", ["y"]);
    setIssues("one", new Map([["/about", a]]));
    setIssues("two", new Map([["/", home]]));
    expect([issueAt("/about/"), issueAt("/about"), issueAt("/"), issueAt("/blog/")]).toEqual([
      a,
      a,
      home,
      undefined,
    ]);
    setIssues("one", new Map());
    expect(issueAt("/about/")).toBeUndefined();
  });

  test("a folder's page: its own, or the list that shows an entry with none", () => {
    expect(
      [
        ["lab/projects/coffee-table", true],
        ["", true],
        ["blog/posts/2023-03-a-post", true],
        ["blog/posts/2021-03-elsewhere", false],
        ["professional/software/guidellm", false],
        ["professional/experience/burst", false],
      ].map(([folder, own]) => pageOfFolder(folder as string, own as boolean)),
    ).toEqual([
      "/lab/projects/coffee-table",
      "/",
      "/blog/a-post",
      "/blog",
      "/professional/software",
      "/professional",
    ]);
  });

  test("problems go to the pages their lines name; a line naming no page costs none", () => {
    const pages = byPage("src/content/", "projects", [
      "coffee-table: gear: x",
      "coffee-table: gear: y",
      "studio/albums/antarctica/media.yaml: file 3 names A",
      "blog/posts/2023-03-a-post/page.yaml: a block",
      "no name here",
    ]);
    expect([...pages.keys()]).toEqual([
      "/lab/projects/coffee-table",
      "/studio/albums/antarctica",
      "/blog/a-post",
    ]);
    expect(pages.get("/lab/projects/coffee-table")?.issues).toEqual([
      "coffee-table: gear: x",
      "coffee-table: gear: y",
    ]);
    expect([...byPage("src/content/", "roles", ["burst: no talk"]).keys()]).toEqual([
      "/professional",
    ]);
    expect([...byPage("src/content/", undefined, ["burst: no talk"]).keys()]).toEqual([]);
  });

  test("a report logs each problem and holds it for its page, lines for one page together", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const report = reportByPage("one");
    report(new ContentError("src/content/lab/projects/", ["a: gear: x"]), "projects");
    report(new ContentError("src/content/lab/projects/", ["a: video"]), "projects");
    expect(issueAt("/lab/projects/a/")?.issues).toEqual(["a: gear: x", "a: video"]);
    expect(logged).toHaveBeenCalledTimes(2);
    reportByPage("one");
    expect(issueAt("/lab/projects/a/")).toBeUndefined();
    logged.mockRestore();
  });
});
