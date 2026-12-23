// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A kind's entries as a list page and the picker show them, and a list's new order written into
// the entries' own page.yaml files.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import { stampOf } from "../../../src/site/document.ts";
import { entriesApiOf, isOrdered, readEntries, writeOrder } from "../../../src/site/entries.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

/** A content folder holding these files, by path. */
const content = (files: Record<string, string>): string => {
  const dir = scratch();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

const software = (title: string, order?: number, more = ""): string =>
  `title: ${title}\nsummary: Words.\ndate: 2024\n${order === undefined ? "" : `order: ${order}\n`}${more}facts:\n  owner: me\n`;

const SITE = {
  "professional/software/page.yaml": "title: Software\nbody:\n  - cards: software\n",
  "professional/software/a/page.yaml": software("A", 2, "pin: true\npriority: 1\n"),
  "professional/software/b/page.yaml": software("B", 1, "draft: true\n"),
  "professional/software/c/page.yaml": software("C"),
  "professional/experience/job/page.yaml":
    "title: Job\ndate: 2016\norder: 2\nfacts:\n  titles: [Engineer]\n",
  "professional/experience/school/page.yaml":
    "title: School\ndate: 2012\norder: 1\nfacts:\n  school: true\n  titles: [BS]\n",
  "blog/posts/2024-01-02-new/page.yaml": "title: New\ndate: 2024-01-02\nbody: []\n",
  "blog/posts/2023-05-06-old/page.yaml": "title: Old\ndate: 2023-05-06\nbody: []\n",
  "blog/posts/2022-01-01-gone/page.yaml": "- not a map\n",
};

describe("a kind's entries", { tags: ["smoke"] }, () => {
  test("in order, with what the list shows, for a kind that keeps one", () => {
    const dir = content(SITE);
    const read = readEntries(dir, ["software"]);
    expect(read.ordered).toBe(true);
    expect(read.entries.map((e) => [e.folder, e.order])).toEqual([
      ["professional/software/c", undefined],
      ["professional/software/b", 1],
      ["professional/software/a", 2],
    ]);
    expect(read.entries[2]).toMatchObject({
      address: "/professional/software/a",
      path: "/professional/software/a",
      kind: "software",
      title: "A",
      summary: "Words.",
      date: "2024",
      pin: true,
      priority: 1,
      page: false,
      facts: { owner: "me" },
    });
    expect(read.entries[1]?.draft).toBe(true);
  });

  test("newest first for a kind with no order; a narrowed list; a day as YAML reads it", () => {
    const dir = content(SITE);
    const posts = readEntries(dir, ["post", "external"]);
    expect(posts.ordered).toBe(false);
    // A page that isn't a map is still listed, by its folder, so it can be found and mended.
    expect(posts.entries.map((e) => [e.title, e.date, e.page])).toEqual([
      ["New", "2024-01-02", true],
      ["Old", "2023-05-06", true],
      ["blog/posts/2022-01-01-gone", undefined, true],
    ]);
    expect(isOrdered("experience")).toBe(true);
    const schools = readEntries(dir, ["experience"], { school: true });
    expect(schools.entries.map((e) => e.title)).toEqual(["School"]);
    const roles = readEntries(dir, ["experience"], { school: false });
    expect(roles.entries.map((e) => e.title)).toEqual(["Job"]);
    expect(roles.entries[0]?.page).toBe(false);
    expect(readEntries(dir, []).ordered).toBe(false);
    expect(() => readEntries(dir, ["nothing"])).toThrow(/nothing/);
  });
});

describe("a list's new order", { tags: ["sanity"] }, () => {
  test("the entries take the places the list held; only changed files are written", () => {
    const dir = content(SITE);
    const file = (slug: string) => join(dir, `professional/software/${slug}/page.yaml`);
    const before = readFileSync(file("c"), "utf8");
    // b (1) and a (2) swap; c, with no order, takes no place and is made whole with them.
    expect(writeOrder(dir, ["professional/software/a", "professional/software/b"], {})).toBe(2);
    expect(readFileSync(file("a"), "utf8")).toMatch(/^order: 1$/m);
    expect(readFileSync(file("b"), "utf8")).toMatch(/^order: 2$/m);
    expect(readFileSync(file("c"), "utf8")).toBe(before);
    // The same order again writes nothing.
    expect(writeOrder(dir, ["professional/software/a", "professional/software/b"], {})).toBe(0);
    // A place held twice, or none, is made whole: 1, 2, 3.
    const all = ["c", "a", "b"].map((s) => `professional/software/${s}`);
    expect(writeOrder(dir, all, {})).toBe(3);
    expect(readEntries(dir, ["software"]).entries.map((e) => e.title)).toEqual(["C", "A", "B"]);
  });

  test("refuses a folder named twice, one with no page or no order, and one changed since", () => {
    const dir = content(SITE);
    const a = "professional/software/a";
    expect(() => writeOrder(dir, [a, a], {})).toThrow(InputError);
    expect(() => writeOrder(dir, ["professional/software/x"], {})).toThrow(/has no page\.yaml/);
    expect(() => writeOrder(dir, ["blog/posts/2024-01-02-new"], {})).toThrow(
      /isn't listed by its order/,
    );
    expect(() => writeOrder(dir, ["blog/posts/2022-01-01-gone"], {})).toThrow(
      /isn't listed by its order/,
    );
    expect(() => writeOrder(dir, [a], { [a]: "old" })).toThrow(/changed since the panel read it/);
    const text = readFileSync(join(dir, a, "page.yaml"), "utf8");
    // Its place is its own already.
    expect(writeOrder(dir, [a], { [a]: stampOf(text) })).toBe(0);
  });
});

describe("the entries' routes", { tags: ["sanity"] }, () => {
  test("read a kind's entries, narrowed; write a new order; refuse what isn't one", async () => {
    const dir = content(SITE);
    // Mounted as the tool mounts it, which answers a refusal with 400.
    const api = new Hono()
      .route("/", entriesApiOf({ content: dir }))
      .onError((e, c) => c.json({ error: e.message }, e instanceof InputError ? 400 : 500));
    const json = { "content-type": "application/json" };
    const got = await api.request(
      `/entries?kinds=experience&where=${encodeURIComponent('{"school":true}')}`,
    );
    expect(((await got.json()) as { entries: { title: string }[] }).entries).toHaveLength(1);
    expect((await api.request("/entries?kinds=software&where=")).status).toBe(200);
    // A narrowing that isn't a map is refused.
    expect((await api.request("/entries?kinds=software&where=%5B1%5D")).status).toBe(400);
    expect((await api.request("/entries?kinds=software&where=%7B")).status).toBe(400);
    const put = (body: unknown) =>
      api.request("/entries/order", { method: "PUT", headers: json, body: JSON.stringify(body) });
    const a = "professional/software/a";
    const b = "professional/software/b";
    const wrote = await put({ folders: [a, b], stamps: {} });
    expect(await wrote.json()).toEqual({ wrote: 2 });
    expect((await put({ folders: [a], stamps: { [a]: "old" } })).status).toBe(409);
    expect((await put({ folders: [a, a], stamps: {} })).status).toBe(400);
  });
});
