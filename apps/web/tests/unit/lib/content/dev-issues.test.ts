// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The dev server's content problems, each held for the page it costs.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  heldRead,
  inFolder,
  issueAt,
  oneAtATime,
  pageOfFolder,
  reportByPage,
  setIssues,
} from "../../../../src/lib/content/dev-issues";
import { ContentError } from "../../../../src/lib/content/problems";

/** A read that stops with a problem. */
const fails = (error: unknown) => (): never => {
  throw error;
};

afterEach(() => {
  setIssues("one", new Map());
  setIssues("two", new Map());
});

/** Reports these lines and gives what each page that asks then holds, by its address. */
const heldFor = (
  collection: string | undefined,
  lines: readonly string[],
  pages: readonly string[],
): Record<string, readonly string[] | undefined> => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  reportByPage("one")(new ContentError("src/content/", lines), collection);
  logged.mockRestore();
  return Object.fromEntries(pages.map((page) => [page, issueAt(page)?.issues]));
};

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
    const lines = [
      "coffee-table: gear: x",
      "coffee-table: gear: y",
      "studio/albums/antarctica/media.yaml: file 3 names A",
      "blog/posts/2023-03-a-post/page.yaml: a block",
      "no name here",
    ];
    expect(
      heldFor("projects", lines, [
        "/lab/projects/coffee-table",
        "/studio/albums/antarctica",
        "/blog/a-post",
        "/lab/projects",
        "/",
      ]),
    ).toEqual({
      "/lab/projects/coffee-table": lines.slice(0, 2),
      "/studio/albums/antarctica": [lines[2]],
      "/blog/a-post": [lines[3]],
      "/lab/projects": undefined,
      "/": undefined,
    });
    // A role is on Professional; a line whose collection isn't known names no page.
    expect(heldFor("roles", ["burst: no talk"], ["/professional"])).toEqual({
      "/professional": ["burst: no talk"],
    });
    expect(heldFor(undefined, ["burst: no talk"], ["/professional", "/"])).toEqual({
      "/professional": undefined,
      "/": undefined,
    });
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

  test("a media.yaml's problem goes to the page that shows it: Home, or a card-only entry's list", () => {
    const PAGES = {
      "/": "home/media.yaml: file 1 has no alt",
      "/professional/research": "professional/research/a-paper/media.yaml: file 1 has no alt",
      "/professional/speaking": "professional/speaking/a-talk/media.yaml: file 2 has no alt",
      "/professional/software": "professional/software/guidellm/media.yaml: file 1 has no alt",
      "/professional": "professional/experience/burst/media.yaml: file 1 has no alt",
      "/lab/projects/coffee-table": "lab/projects/coffee-table/media.yaml: file 1 has no alt",
    };
    expect(heldFor(undefined, Object.values(PAGES), Object.keys(PAGES))).toEqual(
      Object.fromEntries(Object.entries(PAGES).map(([page, line]) => [page, [line]])),
    );
  });

  describe("a read that stops at its first problem", () => {
    const ROOT = "/site/src/content";
    const bad = new ContentError(`${ROOT}/lab/recipes/ragu/recipe.cook`, ["time: not a time"]);

    test("a build lets the problem through", () => {
      expect(() => heldRead("one", "/lab/recipes", ROOT, fails(bad), [], false)).toThrow(bad);
      expect(issueAt("/lab/recipes")).toBeUndefined();
    });

    test("the dev server logs it, holds it for the list and the entry's page, and goes on empty", () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(heldRead("one", "/lab/recipes", ROOT, fails(bad), [], true)).toEqual([]);
      expect(logged).toHaveBeenCalledWith(String(bad));
      expect([issueAt("/lab/recipes/"), issueAt("/lab/recipes/ragu/")]).toEqual([bad, bad]);
      expect(issueAt("/lab/recipes/bread/")).toBeUndefined();
      // The file fixed, the next read clears what was held.
      expect(heldRead("one", "/lab/recipes", ROOT, () => ["ragu"], [], true)).toEqual(["ragu"]);
      expect(issueAt("/lab/recipes/ragu/")).toBeUndefined();
      logged.mockRestore();
    });

    test("a problem in a file outside the kind's folders is held for the list alone", () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const site = new ContentError(`${ROOT}/site.yaml`, ["weights.flour: not a number"]);
      expect(heldRead("one", "/lab/recipes", ROOT, fails(site), {}, true)).toEqual({});
      expect(issueAt("/lab/recipes")).toBe(site);
      expect(issueAt("/")).toBeUndefined();
      logged.mockRestore();
    });

    test("anything but a content problem is not the dev server's to hold", () => {
      const broken = new TypeError("not content");
      expect(() => heldRead("one", "/lab/recipes", ROOT, fails(broken), [], true)).toThrow(broken);
    });
  });
});

describe("the dev server's reloads", { tags: ["sanity"] }, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("a burst of changes is one read, and a change during a read is one more after it", async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    const gate: { open?: () => void } = {};
    const run = vi.fn<() => Promise<void>>(async () => {
      order.push("start");
      await new Promise<void>((done) => {
        gate.open = done;
      });
      order.push("end");
    });
    const changed = oneAtATime(run);
    changed();
    changed();
    changed();
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40);
    expect(run).toHaveBeenCalledOnce();
    // Two changes while it reads: it is not started again until it ends, and then once.
    changed();
    changed();
    await vi.advanceTimersByTimeAsync(40 * 3);
    expect(run).toHaveBeenCalledOnce();
    gate.open?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["start", "end", "start"]);
    gate.open?.();
    await vi.advanceTimersByTimeAsync(40 * 3);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test("a read that fails still lets the next change read again", async () => {
    vi.useFakeTimers();
    const run = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("mid-edit"))
      .mockResolvedValue(undefined);
    const changed = oneAtATime(async () => {
      await run().catch(() => undefined);
    });
    changed();
    await vi.advanceTimersByTimeAsync(40);
    changed();
    await vi.advanceTimersByTimeAsync(40);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test("a path counts as the content folder's only inside it, not beside it", () => {
    expect(inFolder("src/content", "src/content/lab/page.yaml")).toBe(true);
    expect(inFolder("src/content", "src/content")).toBe(true);
    expect(inFolder("src/content", "src/content-old/page.yaml")).toBe(false);
    expect(inFolder("src/content", "src/pages/index.astro")).toBe(false);
  });
});
