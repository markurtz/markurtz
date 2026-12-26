// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's History: the panel's saves (close ones of the same fields joined), its record's runs and
// git's commits of its own files, newest first.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { activityOf, historyOf, saveLog } from "../../../src/site/history.ts";
import { git, PREFIX, scratchRepo, write } from "../../helpers/repo.ts";

const log = () => join(mkdtempSync(join(tmpdir(), "manage-saves-")), "history", "saves.jsonl");

/** A time on 23 December 2026, ten minutes apart for each step. */
const at = (m: number) => new Date(Date.UTC(2026, 11, 23, 10, m * 10));

const runOf = (command: string, counts?: Record<string, number>) => ({
  at: "2026-12-20T00:00:00Z",
  command,
  ...(counts ? { counts } : {}),
});
const recordOf = (runs: unknown[]) => JSON.stringify({ runs });

describe("a page's History", { tags: ["smoke"] }, () => {
  test("a save logged by its keys, as an older Site manager wrote it, reads in the forms' words", () => {
    const saves = saveLog(log());
    saves.add("lab/projects/table", ["facts.gear", "summary", "Text"]);
    saves.add("lab/projects/table", ["facts.gear", "Gear"]);
    expect(saves.of("lab/projects/table").map((h) => h.what)).toEqual([
      "Gear",
      "Gear, Summary, Text",
    ]);
  });

  test("the log keeps its newest lines, the oldest saves going before any publish", () => {
    const file = log();
    const saves = saveLog(file, 3);
    saves.add("about", ["Title"], at(0));
    saves.published(["about"], "content: update About", "https://x/pull/3", { a: "1" }, at(1));
    for (const [i, f] of ["Summary", "Text", "Gear", "Date"].entries())
      saves.add("about", [f], at(2 + i));
    expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(3);
    expect(saves.all().map((h) => h.what)).toEqual(["Date", "Gear", "content: update About"]);
    expect([...saves.ours("a")]).toEqual(["1"]);
    // Publishes alone over the most: the oldest goes.
    for (const n of [4, 5, 6])
      saves.published(["about"], `p${n}`, `https://x/pull/${n}`, {}, at(n * 2));
    expect(saves.all().map((h) => h.what)).toEqual(["p6", "p5", "p4"]);
  });

  test("a page deleted offers its put back until it is put back, in its History too", () => {
    const saves = saveLog(log());
    saves.add("lab/new", ["Title"], at(0));
    saves.deleted("lab/new", "New", "t1", at(1));
    saves.published(["about"], "content: update About", "https://x/pull/3", {}, at(2));
    expect(saves.of("lab/new")).toEqual([
      { at: at(1).toISOString(), kind: "deleted", what: "New", folder: "lab/new", trash: "t1" },
      { at: at(0).toISOString(), kind: "save", what: "Title", folder: "lab/new" },
    ]);
    saves.putBack("t1", at(3));
    expect(saves.of("lab/new")[0]).not.toHaveProperty("trash");
    expect(saves.all().map((h) => h.kind)).toEqual(["publish", "deleted", "save"]);
  });

  test("saves of the same fields close together are one line; others stand apart", () => {
    const file = log();
    const saves = saveLog(file);
    expect(saves.of("about")).toEqual([]);
    saves.add("about", ["Title"], new Date("2026-12-23T10:00:00Z"));
    saves.add("about", ["Title"], new Date("2026-12-23T10:03:00Z"));
    saves.add("home", ["Summary"], new Date("2026-12-23T10:04:00Z"));
    saves.add("about", ["Summary"], new Date("2026-12-23T10:05:00Z"));
    saves.add("about", ["Summary"], new Date("2026-12-23T10:20:00Z"));
    writeFileSync(file, "not json\n", { flag: "a" });
    expect(saves.of("about")).toEqual([
      { at: "2026-12-23T10:20:00.000Z", kind: "save", what: "Summary", folder: "about" },
      { at: "2026-12-23T10:05:00.000Z", kind: "save", what: "Summary", folder: "about" },
      { at: "2026-12-23T10:03:00.000Z", kind: "save", what: "Title", folder: "about" },
    ]);
    // A Publish is on the History of each page it took, and in the whole log.
    saves.published(
      ["about", "lab"],
      "content: update About",
      "https://x/pull/3",
      { "apps/web/src/content/about/page.yaml": "b1" },
      new Date("2026-12-23T11:00:00Z"),
    );
    const publish = {
      at: "2026-12-23T11:00:00.000Z",
      kind: "publish",
      what: "content: update About",
      url: "https://x/pull/3",
    };
    expect(saves.of("about")[0]).toEqual(publish);
    // The versions it sent are this machine's own, by file.
    expect([...saves.ours("apps/web/src/content/about/page.yaml")]).toEqual(["b1"]);
    expect(saves.ours("apps/web/src/content/page.yaml").size).toBe(0);
    expect(saves.of("home")).toEqual([
      { at: "2026-12-23T10:04:00.000Z", kind: "save", what: "Summary", folder: "home" },
    ]);
    expect(saves.all().map((h) => [h.kind, h.folder, h.at.slice(11, 16)])).toEqual([
      ["publish", undefined, "11:00"],
      ["save", "about", "10:20"],
      ["save", "about", "10:05"],
      ["save", "home", "10:04"],
      ["save", "about", "10:03"],
    ]);
  });

  test("a third save joined to a page's line leaves another page's line alone", () => {
    const saves = saveLog(log());
    saves.add("about", ["Title"], new Date("2026-12-23T10:00:00Z"));
    saves.add("home", ["Summary"], new Date("2026-12-23T10:01:00Z"));
    saves.add("about", ["Title"], new Date("2026-12-23T10:02:00Z"));
    saves.add("about", ["Title"], new Date("2026-12-23T10:03:00Z"));
    expect(saves.all().toSorted((a, b) => a.at.localeCompare(b.at))).toEqual([
      { at: "2026-12-23T10:01:00.000Z", kind: "save", what: "Summary", folder: "home" },
      { at: "2026-12-23T10:03:00.000Z", kind: "save", what: "Title", folder: "about" },
    ]);
  });

  test("its record's runs and git's commits of its own files, newest first", async () => {
    const repo = scratchRepo({
      "about/page.yaml": "title: About\n",
      "about/media.yaml": "runs:\n  - at: '2020-01-01T00:00:00Z'\n    command: media sync about\n",
      "about/sub/page.yaml": "title: Under About\n",
      "studio/page.yaml": "title: Studio\n",
      "studio/media.yaml": "files: [\n",
      "lab/page.yaml": "title: Lab\n",
      "lab/media.yaml": "files: []\n",
    });
    write(repo.content, { "about/sub/page.yaml": "title: Under, changed\n" });
    git(repo.root, "commit", "--quiet", "-am", "content: change the page under About");
    const saves = saveLog(log());
    saves.add("about", ["Title"], new Date("2099-01-01T00:00:00Z"));
    const ctx = { run: repo.run, content: repo.content, prefix: PREFIX };
    const found = await historyOf(ctx, saves, "about");
    expect(found.map((h) => [h.kind, h.what])).toEqual([
      ["save", "Title"],
      ["commit", "start"],
      ["sync", "Nothing changed"],
    ]);
    expect(found[1]).toMatchObject({
      who: "Mark Kurtz",
      commit: expect.stringMatching(/^[0-9a-f]{7,}$/),
    });
    // A broken record, a page with no record, and a repository git can't read show what's left.
    expect((await historyOf(ctx, saves, "studio")).map((h) => h.kind)).toEqual(["commit"]);
    // A record with no runs yet.
    expect((await historyOf(ctx, saves, "lab")).map((h) => h.kind)).toEqual(["commit"]);
    expect(await historyOf(ctx, saves, "nowhere")).toEqual([]);
    const lost = { ...ctx, run: async () => ({ code: 128, out: "", err: "fatal" }) };
    expect(await historyOf(lost, saves, "studio")).toEqual([]);
  });

  test("Activity says each run, page made, link made and take back in words, never as commands", () => {
    const repo = scratchRepo({
      "a/media.yaml": recordOf([
        runOf("media sync paper --to a --yes", { new: 3, "details changed": 1, same: 9 }),
        runOf("media catalog new paper a --from paper --yes"),
        runOf("media app: remove", { removed: 2 }),
        runOf("media catalog set --title A"),
        runOf("written by hand"),
      ]),
      "studio/clients/lee/media.yaml": recordOf([runOf("media app: sync", { new: 12 })]),
    });
    const saves = saveLog(log());
    saves.made("lab/new", "New", new Date("2026-12-21T00:00:00Z"));
    saves.linked("studio/clients/lee", "Lee", new Date("2026-12-22T00:00:00Z"));
    saves.tookBack(
      ["a"],
      "Take back: content: update A",
      "https://x/pull/4",
      new Date("2026-12-23T00:00:00Z"),
    );
    const seen = activityOf(repo.content, saves, ["a", "studio/clients/lee"]);
    expect(seen.map((h) => [h.kind, h.what, h.folder])).toEqual([
      ["took back", "Take back: content: update A", undefined],
      ["linked", "Lee", "studio/clients/lee"],
      ["made", "New", "lab/new"],
      ["sync", "3 new, 1 details changed", "a"],
      ["sync", "Record made", "a"],
      ["sync", "Pictures removed · 2 removed", "a"],
      ["sync", "Details set", "a"],
      ["sync", "Written by hand", "a"],
      ["sent", "12 new", "studio/clients/lee"],
    ]);
    expect(saves.of("lab/new").map((h) => h.kind)).toEqual(["made"]);
    expect(saves.of("a").map((h) => h.kind)).toEqual(["took back"]);
  });
});
