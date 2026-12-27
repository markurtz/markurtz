// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Changes: what differs from live (origin/main), by page and field, on a scratch repository; Undo
// of one field keeps the other lines, Undo of a file puts it back byte for byte, and neither
// touches git's index or the branch checked out.
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import {
  changesOf,
  deletePage,
  heldPages,
  undoField,
  undoFile,
} from "../../../src/site/changes.ts";
import { StaleError } from "../../../src/site/document.ts";
import { stampOf } from "../../../src/site/files.ts";
import { InputError } from "../../../src/shared/job.ts";
import { git, PREFIX, scratchRepo, write } from "../../helpers/repo.ts";
import { tempFolder } from "../../helpers/temp.ts";

const HOME =
  "# Home, by hand.\ntitle: Mark Kurtz\nsummary: Hi.\nbody:\n  - section: One\n  - text: Words.\n";
const TALK = "title: A talk\ndate: 2026-10\nfacts:\n  venue: MIT\n  org: red-hat\n";
const START = {
  "page.yaml": HOME,
  "site.yaml": "labels: {}\n",
  "professional/speaking/a-talk/page.yaml": TALK,
  "professional/speaking/a-talk/media.yaml": "kind: talk\nnext: 1\nfiles: []\n",
  "about/page.yaml": "title: About\n",
};

/** A Toolkit page with one gear row of lenses. */
const gear = (lenses: string, summary = "Wide to telephoto.") =>
  `title: Toolkit\nbody:\n  - gear: Lenses\n    summary: ${summary}\n    groups:\n      Telephoto: [${lenses}]\n`;

const ctxOf = (repo: ReturnType<typeof scratchRepo>) => ({
  run: repo.run,
  content: repo.content,
  prefix: PREFIX,
});

describe("what differs from live", { tags: ["smoke"] }, () => {
  test("nothing, at first", async () => {
    const repo = scratchRepo(START);
    expect(await changesOf(ctxOf(repo))).toEqual([]);
  });

  test("by page and field: changed, added and removed pages, records and settings", async () => {
    const repo = scratchRepo(START);
    write(repo.content, {
      "page.yaml": HOME.replace("Hi.", "Hello.").replace(
        "  - text: Words.\n",
        "  - text: More.\n  - note: Tip.\n",
      ),
      "professional/speaking/a-talk/page.yaml": TALK.replace("  org: red-hat\n", "  yt: abc\n"),
      "professional/speaking/a-talk/media.yaml": "kind: talk\nnext: 2\nfiles: []\n",
      "lab/recipes/biscuits/page.yaml": "title: Biscuits\n",
      "site.yaml": "labels: { a: 1 }\n",
      "README.md": "# The guide\n",
      "lab/stray.txt": "loose\n",
    });
    rmSync(join(repo.content, "about"), { recursive: true });
    const found = await changesOf(ctxOf(repo));
    expect(found.map((p) => [p.folder, p.title, p.address])).toEqual([
      ["", "Mark Kurtz", "/"],
      ["about", "About", "/about/"],
      ["lab/recipes/biscuits", "Biscuits", "/lab/recipes/biscuits/"],
      ["professional/speaking/a-talk", "A talk", "/professional/speaking/a-talk/"],
      [undefined, "Settings", undefined],
    ]);
    const [home, about, biscuits, talk, settings] = found;
    expect(home?.files).toEqual([
      {
        file: "page.yaml",
        how: "changed",
        stamp: stampOf(readFileSync(join(repo.content, "page.yaml"), "utf8")),
        fields: [
          // A value said in a few words carries both sides.
          { path: ["summary"], name: "Summary", how: "changed", was: "Hi.", now: "Hello." },
          // The body by the kinds of the rows that moved, as the page's list names them.
          {
            path: ["body"],
            name: "Text, Note",
            how: "changed",
            rows: { added: 1, changed: 1, removed: 0 },
          },
        ],
      },
    ]);
    expect(about?.files).toEqual([{ file: "about/page.yaml", how: "removed" }]);
    expect(biscuits?.files).toMatchObject([
      { file: "lab/recipes/biscuits/page.yaml", how: "added" },
    ]);
    expect(talk?.files.map((f) => [f.file, f.how, f.fields, f.said])).toEqual([
      // A record whose pictures didn't move is said as its order or history.
      ["professional/speaking/a-talk/media.yaml", "changed", undefined, [{ kind: "record" }]],
      [
        "professional/speaking/a-talk/page.yaml",
        "changed",
        [
          { path: ["facts", "yt"], name: "YouTube video", how: "added", now: "abc" },
          { path: ["facts", "org"], name: "Organization", how: "removed", was: "red-hat" },
        ],
        undefined,
      ],
    ]);
    expect(settings?.files).toMatchObject([
      { file: "lab/stray.txt", how: "added" },
      { file: "README.md", how: "added" },
      {
        file: "site.yaml",
        how: "changed",
        said: [{ kind: "setting", path: ["labels", "a"], how: "added" }],
      },
    ]);
  });

  test("gear a page's groups gained, as Toolkit takes a lens, says which; other body changes don't", async () => {
    const repo = scratchRepo({ ...START, "toolkit/page.yaml": gear("RF100-400mm") });
    write(repo.content, { "toolkit/page.yaml": gear("RF100-400mm, RF100-500mm") });
    const [toolkit] = await changesOf(ctxOf(repo));
    expect(toolkit?.files[0]?.fields?.[0]).toMatchObject({
      path: ["body"],
      gear: [{ where: "Lenses › Telephoto", added: ["RF100-500mm"], removed: [] }],
    });
    // A summary written anew is a change to the body, said as one.
    write(repo.content, { "toolkit/page.yaml": gear("RF100-400mm, RF100-500mm", "All Canon.") });
    const [again] = await changesOf(ctxOf(repo));
    expect(again?.files[0]?.fields?.[0]?.gear).toBeUndefined();
  });

  test("compares the files here with live, whatever is checked out or in the index", async () => {
    const repo = scratchRepo(START);
    git(repo.root, "switch", "--quiet", "-c", "feature");
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    git(repo.root, "commit", "--quiet", "-am", "on a branch");
    write(repo.content, { "page.yaml": HOME.replace("Hi.", "Yo.") });
    git(repo.root, "add", "-A");
    git(repo.root, "checkout", "--quiet", "--detach");
    const index = git(repo.root, "diff", "--cached", "--stat");
    const found = await changesOf(ctxOf(repo));
    expect(found.map((p) => p.folder)).toEqual(["", "about"]);
    expect(git(repo.root, "diff", "--cached", "--stat")).toBe(index);
  });

  test("a content folder emptied here lists every live file as removed", async () => {
    const repo = scratchRepo(START);
    rmSync(repo.content, { recursive: true });
    const found = await changesOf(ctxOf(repo));
    expect(found.flatMap((p) => p.files.map((f) => f.how))).toEqual(
      Object.keys(START).map(() => "removed"),
    );
  });

  test("a repository with no origin/main says to fetch", async () => {
    const repo = scratchRepo(START);
    git(repo.root, "update-ref", "-d", "refs/remotes/origin/main");
    await expect(changesOf(ctxOf(repo))).rejects.toThrow(InputError);
    await expect(changesOf(ctxOf(repo))).rejects.toThrow(/fetch it/);
  });

  test("a page that doesn't parse here is named by live's title; one with no title by its folder", async () => {
    const repo = scratchRepo(START);
    write(repo.content, {
      "about/page.yaml": "title: [broken\n",
      "toolkit/page.yaml": "summary: none\n",
      "page.yaml": "summary: none\n",
    });
    const found = await changesOf(ctxOf(repo));
    expect(found.map((p) => p.title)).toEqual(["Home", "About", "toolkit"]);
    expect(found[1]?.files[0]?.fields).toEqual([
      { path: ["title"], name: "Title", how: "removed", was: "About" },
    ]);
  });
});

/** How a page's fields differ from live's, one page at a time. */
const differ = async (was: unknown, now: unknown, folder = "about") => {
  const file = `${folder}/page.yaml`;
  const repo = scratchRepo({ ...START, [file]: stringify(was) });
  write(repo.content, { [file]: stringify(now) });
  const found = await changesOf(ctxOf(repo));
  return found.find((p) => p.folder === folder)?.files[0]?.fields;
};
/** A page whose body is these rows of text. */
const rows = (...n: number[]) => ({ title: "A", body: n.map((x) => ({ text: `Row ${x}.` })) });

describe("how fields and rows differ", { tags: ["smoke"] }, () => {
  test("rows by the longest run they share", async () => {
    expect((await differ(rows(1, 2, 3), rows(1, 9, 3, 4)))?.[0]?.rows).toEqual({
      added: 1,
      changed: 1,
      removed: 0,
    });
    expect((await differ(rows(1, 2, 3), rows(3)))?.[0]?.rows).toEqual({
      added: 0,
      changed: 0,
      removed: 2,
    });
  });

  test("a whole facts or body added or taken away; not a document at all", async () => {
    expect(await differ({ title: "A" }, { title: "A", facts: { a: 1 }, body: [1] })).toEqual([
      { path: ["facts", "a"], name: "A", how: "added", now: "1" },
      { path: ["body"], name: "Text", how: "added", rows: { added: 1, changed: 0, removed: 0 } },
    ]);
    expect(await differ({ facts: "odd" }, { facts: 3 })).toEqual([
      { path: ["facts"], name: "Facts", how: "changed", was: "odd", now: "3" },
    ]);
    // A kind's own label, and a body whose rows read the same in a new place.
    expect(
      await differ({ facts: { gear: [] } }, { facts: { gear: ["Saw"] } }, "lab/projects/table"),
    ).toEqual([{ path: ["facts", "gear"], name: "Gear", how: "changed", now: "Saw" }]);
    expect(await differ({ body: [] }, { body: "odd" })).toEqual([
      { path: ["body"], name: "Body", how: "changed", rows: { added: 0, changed: 0, removed: 0 } },
    ]);
    expect((await differ(["y"], ["x"])) ?? []).toEqual([]);
  });
});

describe("undo", { tags: ["smoke"] }, () => {
  test("one field goes back as live has it, every other line kept", async () => {
    const repo = scratchRepo(START);
    const edited = HOME.replace("Hi.", "Hello.").replace("Mark Kurtz", "Mark");
    write(repo.content, { "page.yaml": edited });
    const ctx = ctxOf(repo);
    await undoField(ctx, "page.yaml", stampOf(edited), ["summary"]);
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe(
      HOME.replace("Mark Kurtz", "Mark"),
    );
    // A field live doesn't have is taken out.
    const more = `${HOME}tags: [a]\n`;
    write(repo.content, { "page.yaml": more });
    await undoField(ctx, "page.yaml", stampOf(more), ["tags"]);
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe(HOME);
  });

  test("a field is refused over a changed file, outside a page.yaml, or with no live page", async () => {
    const repo = scratchRepo(START);
    const ctx = ctxOf(repo);
    await expect(undoField(ctx, "page.yaml", "old", ["summary"])).rejects.toBeInstanceOf(
      StaleError,
    );
    await expect(undoField(ctx, "site.yaml", "x", ["labels"])).rejects.toThrow(/isn't a page's/);
    await expect(undoField(ctx, "../x/page.yaml", "x", ["a"])).rejects.toThrow(/isn't a page's/);
    write(repo.content, { "lab/new/page.yaml": "title: New\n" });
    await expect(
      undoField(ctx, "lab/new/page.yaml", stampOf("title: New\n"), ["title"]),
    ).rejects.toThrow(/live has no/);
  });

  test("a file goes back byte for byte, a new one goes, a removed one comes back; the index stays", async () => {
    const repo = scratchRepo(START);
    const ctx = ctxOf(repo);
    write(repo.content, {
      "page.yaml": "title: Changed\n",
      "lab/new/page.yaml": "title: New\n",
      "lab/kept/page.yaml": "title: Kept\n",
      "about/more/page.yaml": "title: More\n",
    });
    rmSync(join(repo.content, "about/page.yaml"));
    git(repo.root, "add", "-A");
    const index = git(repo.root, "diff", "--cached");
    await undoFile(ctx, "page.yaml", stampOf("title: Changed\n"));
    expect(readFileSync(join(repo.content, "page.yaml"), "utf8")).toBe(HOME);
    await undoFile(ctx, "lab/new/page.yaml", stampOf("title: New\n"));
    // Its emptied folder goes too, and no folder that still holds something.
    expect(existsSync(join(repo.content, "lab/new"))).toBe(false);
    expect(existsSync(join(repo.content, "lab/kept/page.yaml"))).toBe(true);
    await undoFile(ctx, "about/more/page.yaml", stampOf("title: More\n"));
    expect(existsSync(join(repo.content, "about/more"))).toBe(false);
    await undoFile(ctx, "lab/kept/page.yaml", stampOf("title: Kept\n"));
    expect(existsSync(join(repo.content, "lab"))).toBe(false);
    expect(existsSync(repo.content)).toBe(true);
    await undoFile(ctx, "about/page.yaml", undefined);
    expect(readFileSync(join(repo.content, "about/page.yaml"), "utf8")).toBe("title: About\n");
    expect(git(repo.root, "diff", "--cached")).toBe(index);
    await expect(undoFile(ctx, "page.yaml", "old")).rejects.toBeInstanceOf(StaleError);
    await expect(undoFile(ctx, "../../package.json", undefined)).rejects.toThrow(
      /isn't in the content/,
    );
  });

  test("a folder linked to one outside the content folder is no way out of it", async () => {
    const repo = scratchRepo(START);
    const ctx = ctxOf(repo);
    const away = tempFolder("manage-away-");
    writeFileSync(join(away, "page.yaml"), "title: Away\n");
    symlinkSync(away, join(repo.content, "lab"));
    const stamp = stampOf("title: Away\n");
    await expect(undoFile(ctx, "lab/page.yaml", stamp)).rejects.toThrow(
      "lab/page.yaml isn't in the content folder",
    );
    await expect(undoField(ctx, "lab/page.yaml", stamp, ["title"])).rejects.toThrow(
      "lab/page.yaml isn't a page's page.yaml",
    );
    expect(readFileSync(join(away, "page.yaml"), "utf8")).toBe("title: Away\n");
  });
});

describe("pages with picture edits held", { tags: ["sanity"] }, () => {
  test("names each page an album's held edits are for, by its title", () => {
    const dir = tempFolder("held-");
    write(dir, {
      "page.yaml": "title: Home\n",
      "studio/albums/ice/page.yaml": "title: Ice\n",
      "studio/albums/bare/page.yaml": "- a list\n",
      "studio/albums/torn/page.yaml": "title: [\n",
    });
    expect(heldPages(dir, {})).toEqual([]);
    expect(
      heldPages(dir, { "studio/albums/ice": 2, "studio/albums/bare": 1, "studio/albums/gone": 4 }),
    ).toEqual([
      {
        folder: "studio/albums/bare",
        address: "/studio/albums/bare/",
        title: "studio/albums/bare",
        held: 1,
      },
      { folder: "studio/albums/ice", address: "/studio/albums/ice/", title: "Ice", held: 2 },
    ]);
    // A page whose file can't be read just now is listed by its folder, not a failed answer.
    expect(heldPages(dir, { "studio/albums/torn": 3 })).toEqual([
      {
        folder: "studio/albums/torn",
        address: "/studio/albums/torn/",
        title: "studio/albums/torn",
        held: 3,
      },
    ]);
    rmSync(dir, { recursive: true });
  });

  test("deleting a page is refused for Home and for a folder with no page", async () => {
    const repo = scratchRepo({ "page.yaml": "title: Home\n" });
    const bin = join(tempFolder("manage-bin-"), "t");
    await expect(deletePage(ctxOf(repo), "", bin)).rejects.toThrow(/is on the site/);
    await expect(deletePage(ctxOf(repo), "gone", bin)).rejects.toThrow(
      /gone has no page to delete/,
    );
  });
});
