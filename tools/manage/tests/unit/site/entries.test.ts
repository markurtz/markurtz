// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A kind's entries as a list page and the picker show them, in the site's order.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import { type Entries, entriesApiOf } from "../../../src/site/entries.ts";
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

const software = (title: string, date: number, more = ""): string =>
  `title: ${title}\nsummary: Words.\ndate: ${date}\n${more}facts:\n  owner: me\n`;

const SITE = {
  "professional/software/page.yaml": "title: Software\nbody:\n  - cards: software\n",
  "professional/software/a/page.yaml": software("A", 2019, "pin: true\npriority: 1\n"),
  "professional/software/b/page.yaml": software("B", 2020, "draft: true\n"),
  "professional/software/c/page.yaml": software("C", 2024),
  "professional/software/d/page.yaml": software("D", 2024, "priority: 2\n"),
  "professional/experience/job/page.yaml":
    "title: Job\ndate: 2016\nuntil: 2018\nfacts:\n  titles: [Engineer]\n",
  "professional/experience/now/page.yaml": "title: Now\ndate: 2016\nfacts:\n  titles: [Lead]\n",
  "professional/experience/school/page.yaml":
    "title: School\ndate: 2012\nfacts:\n  school: true\n  titles: [BS]\n",
  "blog/posts/2024-01-02-new/page.yaml": "title: New\ndate: 2024-01-02\nbody: []\n",
  "blog/posts/2023-05-06-old/page.yaml": "title: Old\ndate: 2023-05-06\nbody: []\n",
  "blog/posts/2022-01-01-gone/page.yaml": "- not a map\n",
};

/** The routes over a content folder, mounted as the tool mounts them: a refusal answers 400. */
const routes = (dir: string): Hono =>
  new Hono()
    .route("/", entriesApiOf({ content: dir }))
    .onError((e, c) => c.json({ error: e.message }, e instanceof InputError ? 400 : 500));

/** The entries of these kinds, as the panel asks for them. */
const read = async (
  dir: string,
  kinds: readonly string[],
  where?: Record<string, unknown>,
): Promise<Entries> => {
  const query = new URLSearchParams({ kinds: kinds.join(",") });
  if (where) query.set("where", JSON.stringify(where));
  return (await (await routes(dir).request(`/entries?${query}`)).json()) as Entries;
};

describe("a kind's entries", { tags: ["smoke"] }, () => {
  test("pinned first, then newest, then by priority, with what the list shows", async () => {
    const dir = content(SITE);
    const found = await read(dir, ["software"]);
    expect(found.entries.map((e) => e.title)).toEqual(["A", "D", "C", "B"]);
    expect(found.entries[0]).toMatchObject({
      address: "/professional/software/a",
      path: "/professional/software/a",
      kind: "software",
      title: "A",
      summary: "Words.",
      date: "2019",
      pin: true,
      priority: 1,
      page: false,
      facts: { owner: "me" },
    });
    expect(found.entries[3]?.draft).toBe(true);
    // How each stands, as Needs you judges it: a draft has something to check.
    expect(found.entries[3]?.state).toBe("to check");
  });

  test("an album says how many pictures it has, and stands as no pictures with none", async () => {
    const dir = content({
      "studio/page.yaml": "title: Studio\nbody:\n  - cards: album\n",
      "studio/albums/ice/page.yaml": "title: Ice\ndate: 2024-12-24\n",
      "studio/albums/ice/media.yaml": `${JSON.stringify({ kind: "album", next: 3, files: [{ n: 1 }, { n: 2 }] })}\n`,
      "studio/albums/bare/page.yaml": "title: Bare\ndate: 2024-11-01\n",
    });
    const found = await read(dir, ["album"]);
    expect(found.entries.map((e) => [e.title, e.pictures, e.state])).toEqual([
      ["Ice", 2, "to check"],
      ["Bare", undefined, "no pictures"],
    ]);
  });

  test("posts newest first; a narrowed list; a span still going first; a day as YAML reads it", async () => {
    const dir = content(SITE);
    const posts = await read(dir, ["post", "external"]);
    // A page that isn't a map is still listed, by its folder, so it can be found and mended.
    expect(posts.entries.map((e) => [e.title, e.date, e.page])).toEqual([
      ["New", "2024-01-02", true],
      ["Old", "2023-05-06", true],
      ["blog/posts/2022-01-01-gone", undefined, true],
    ]);
    const schools = await read(dir, ["experience"], { school: true });
    expect(schools.entries.map((e) => e.title)).toEqual(["School"]);
    const roles = await read(dir, ["experience"], { school: false });
    expect(roles.entries.map((e) => e.title)).toEqual(["Now", "Job"]);
    expect(roles.entries[0]?.page).toBe(false);
    const none = await routes(dir).request("/entries?kinds=nothing");
    expect([none.status, await none.json()]).toEqual([400, { error: 'no kind "nothing"' }]);
  });
});

describe("the entries' routes", { tags: ["sanity"] }, () => {
  test("read a kind's entries, narrowed; no order is written", async () => {
    const dir = content(SITE);
    const api = routes(dir);
    const json = { "content-type": "application/json" };
    const got = await api.request(
      `/entries?kinds=experience&where=${encodeURIComponent('{"school":true}')}`,
    );
    expect(((await got.json()) as { entries: { title: string }[] }).entries).toHaveLength(1);
    expect((await api.request("/entries?kinds=software&where=")).status).toBe(200);
    // A narrowing that isn't a map is refused.
    expect((await api.request("/entries?kinds=software&where=%5B1%5D")).status).toBe(400);
    expect((await api.request("/entries?kinds=software&where=%7B")).status).toBe(400);
    // No file sets a list's order: there is no route to write one.
    const put = await api.request("/entries/order", {
      method: "PUT",
      headers: json,
      body: JSON.stringify({ folders: ["professional/software/a"], stamps: {} }),
    });
    expect(put.status).toBe(404);
  });
});
