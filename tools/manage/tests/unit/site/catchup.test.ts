// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Bringing this copy up to date once a Publish merged, on scratch clones: main gains what Publish
// sent (and other work), this copy already holds the published files, and it moves to main only
// when every file main changed is main's here or untouched. Other edits stay as they were.
import { chmodSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { catchUp, type CatchUpContext } from "../../../src/site/catchup.ts";
import type { Runner } from "../../../src/site/git.ts";
import { git, PREFIX, type Repo, scratchRepo, write } from "../../helpers/repo.ts";

const START = {
  "about/page.yaml": "title: About me\n",
  "blog/page.yaml": "title: Blog\n",
  "old/page.yaml": "title: Old\n",
};

let repo: Repo;
let ctx: CatchUpContext;
let github: string;

/** A file of the checkout, by its path from the content folder. */
const here = (path: string): string => join(repo.content, path);
const read = (path: string): string => readFileSync(here(path), "utf8");

/** A merge on GitHub: these content files (empty text removes one) and more, pushed to main. */
const merged = (files: Record<string, string>, more: Record<string, string> = {}): void => {
  git(github, "pull", "--quiet", "origin", "main");
  for (const [path, text] of Object.entries(files))
    if (text) write(join(github, PREFIX), { [path]: text });
    else rmSync(join(github, PREFIX, path));
  write(github, more);
  git(github, "add", "-A");
  git(github, "commit", "--quiet", "-m", "content: update");
  git(github, "push", "--quiet", "origin", "HEAD:main");
};

/** What Publish left here: the same files, written in the checkout, uncommitted. */
const published = (files: Record<string, string>): void => {
  for (const [path, text] of Object.entries(files))
    if (text) write(repo.content, { [path]: text });
    else rmSync(here(path));
};

const head = (): string => git(repo.root, "rev-parse", "HEAD").trim();
const status = (): string => git(repo.root, "status", "--porcelain", "--untracked-files=all");

/** A page's file swapped for a folder of that name, in a checkout. */
const swap = (root: string): void => {
  rmSync(join(root, PREFIX, "old/page.yaml"));
  write(join(root, PREFIX), { "old/page.yaml/inner.yaml": "title: Inner\n" });
};

beforeEach(() => {
  repo = scratchRepo(START);
  ctx = { run: repo.run, root: repo.root };
  github = join(repo.root, "..", "github");
  git(join(repo.root, ".."), "clone", "--quiet", repo.origin, github);
});

afterEach(() => {
  rmSync(join(repo.root, ".."), { recursive: true, force: true });
});

describe("bringing this copy up to date", { tags: ["smoke"] }, () => {
  test("a copy on main as GitHub has it has nothing to do", async () => {
    expect(await catchUp(ctx)).toEqual({ state: "current" });
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({ state: "current" });
  });

  test("moves to main in one step, leaving the published files and every other edit alone", async () => {
    const sent = { "about/page.yaml": "title: About me, again\n" };
    merged(sent, { "apps/web/code.ts": "export const x = 1;\n" });
    published(sent);
    // Other work here: an edit of another page, one staged, and a new file of its own.
    write(repo.content, { "blog/page.yaml": "title: Blog, mine\n", "mine.txt": "notes\n" });
    write(repo.root, { "apps/web/package.json": '{ "name": "web" }\n' });
    git(repo.root, "add", "apps/web/package.json");
    const was = head();
    const at = statSync(here("about/page.yaml")).mtimeMs;

    // Only GitHub's main as last fetched is read: not fetched yet, nothing to do.
    expect(await catchUp(ctx)).toEqual({ state: "current" });
    git(repo.root, "fetch", "--quiet", "origin");
    expect(await catchUp(ctx)).toEqual({ state: "behind", commits: 1 });
    expect(head()).toBe(was);

    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({ state: "done", commits: 1 });
    expect(head()).toBe(git(repo.root, "rev-parse", "origin/main").trim());
    expect(git(repo.root, "symbolic-ref", "--short", "HEAD").trim()).toBe("main");
    // The published file wasn't written again; main's other file came in.
    expect(statSync(here("about/page.yaml")).mtimeMs).toBe(at);
    expect(read("about/page.yaml")).toBe(sent["about/page.yaml"]);
    expect(readFileSync(join(repo.root, "apps/web/code.ts"), "utf8")).toBe("export const x = 1;\n");
    // What was left here is just as it was: the staged edit staged, the others not.
    expect(status().split("\n").filter(Boolean).toSorted()).toEqual([
      " M apps/web/src/content/blog/page.yaml",
      "?? apps/web/src/content/mine.txt",
      "M  apps/web/package.json",
    ]);
    expect(existsSync(join(repo.root, ".git", "index.manage"))).toBe(false);
    expect(git(repo.root, "reflog", "-1", "--format=%gs").trim()).toBe(
      "manage: up to date with origin/main",
    );
  });

  test("new and removed pages published come in as they are here", async () => {
    const sent = { "fresh/page.yaml": "title: Fresh\n", "old/page.yaml": "" };
    merged(sent);
    published(sent);
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({ state: "done", commits: 1 });
    expect(status()).toBe("");
    expect(read("fresh/page.yaml")).toBe("title: Fresh\n");
    expect(existsSync(here("old/page.yaml"))).toBe(false);
  });

  test("a merge that changed no file asks git about no path, and moves", async () => {
    git(github, "commit", "--quiet", "--allow-empty", "-m", "chore: nothing");
    git(github, "push", "--quiet", "origin", "HEAD:main");
    const asked: string[][] = [];
    const run: Runner = (cmd, args, options) => {
      asked.push([...args]);
      return repo.run(cmd, args, options);
    };
    expect(await catchUp({ run, root: repo.root }, { write: true, fetch: true })).toEqual({
      state: "done",
      commits: 1,
    });
    // With no path to name, git would list every file of the repository.
    expect(asked.filter(([verb]) => verb === "ls-tree" || verb === "ls-files")).toEqual([]);
    expect(head()).toBe(git(repo.root, "rev-parse", "origin/main").trim());
    expect(status()).toBe("");
  });

  test("a file that became a folder, published here the same way, comes in", async () => {
    git(github, "pull", "--quiet", "origin", "main");
    swap(github);
    git(github, "add", "-A");
    git(github, "commit", "--quiet", "-m", "content: a folder");
    git(github, "push", "--quiet", "origin", "HEAD:main");
    swap(repo.root);
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({ state: "done", commits: 1 });
    expect(status()).toBe("");
  });

  test("a file whose mode changed here differs, though its text is the same", async () => {
    merged({ "about/page.yaml": "title: About me, again\n" });
    chmodSync(here("about/page.yaml"), 0o755);
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({
      state: "refused",
      commits: 1,
      why: "differs",
      files: ["apps/web/src/content/about/page.yaml"],
    });
  });

  test("a long list of files is asked in parts and staged from git's input", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 501 }, (_, i) => [`many/${i}.yaml`, `n: ${i}\n`]),
    );
    merged(many);
    published(many);
    const asked: string[][] = [];
    const run: Runner = (cmd, args, options) => {
      asked.push([...args]);
      return repo.run(cmd, args, options);
    };
    expect(await catchUp({ run, root: repo.root }, { write: true, fetch: true })).toEqual({
      state: "done",
      commits: 1,
    });
    expect(asked.filter(([verb]) => verb === "ls-files").map((a) => a.length)).toEqual([504, 5]);
    expect(asked.find(([verb]) => verb === "update-index")).toEqual([
      "update-index",
      "--add",
      "-z",
      "--stdin",
    ]);
    expect(status()).toBe("");
  });

  test("a page only removed comes in removed", async () => {
    merged({ "old/page.yaml": "" });
    published({ "old/page.yaml": "" });
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({ state: "done", commits: 1 });
    expect(status()).toBe("");
  });

  test("a published file edited again here: nothing changes, and it says which", async () => {
    const sent = { "about/page.yaml": "title: About me, again\n", "fresh/page.yaml": "title: A\n" };
    merged(sent);
    published(sent);
    write(repo.content, { "about/page.yaml": "title: About me, third\n" });
    // A new file here unlike main's, and one main changed that is staged differently.
    write(repo.content, { "fresh/page.yaml": "title: B\n" });
    const was = { head: head(), status: status() };
    const refused = {
      state: "refused",
      commits: 1,
      why: "differs",
      files: [`${PREFIX}/about/page.yaml`, `${PREFIX}/fresh/page.yaml`],
    };
    expect(await catchUp(ctx, { fetch: true })).toEqual(refused);
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual(refused);
    expect({ head: head(), status: status() }).toEqual(was);
    expect(read("about/page.yaml")).toBe("title: About me, third\n");
  });

  test("a file main changed, staged here at another version, differs", async () => {
    merged({ "about/page.yaml": "title: Theirs\n" });
    write(repo.content, { "about/page.yaml": "title: Mine\n" });
    git(repo.root, "add", "-A");
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    expect(await catchUp(ctx, { write: true, fetch: true })).toMatchObject({
      state: "refused",
      why: "differs",
      files: [`${PREFIX}/about/page.yaml`],
    });
  });

  test("a checkout on another branch, or on none, is left alone", async () => {
    merged({ "about/page.yaml": "title: Theirs\n" });
    git(repo.root, "switch", "--quiet", "-c", "feat/words");
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({
      state: "refused",
      commits: 1,
      why: "branch",
      branch: "feat/words",
    });
    git(repo.root, "switch", "--quiet", "--detach");
    expect(await catchUp(ctx, { write: true })).toMatchObject({ why: "branch", branch: "" });
    expect(read("about/page.yaml")).toBe("title: About me\n");
  });

  test("main here with commits GitHub's lacks is left alone", async () => {
    merged({ "about/page.yaml": "title: Theirs\n" });
    write(repo.content, { "blog/page.yaml": "title: Mine\n" });
    git(repo.root, "commit", "--quiet", "-am", "mine");
    const was = head();
    expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({
      state: "refused",
      commits: 1,
      why: "ahead",
    });
    expect(head()).toBe(was);
    // Behind by nothing but ahead: still refused, not current.
    git(repo.root, "reset", "--quiet", "--hard", "origin/main");
    write(repo.content, { "blog/page.yaml": "title: Mine\n" });
    git(repo.root, "commit", "--quiet", "-am", "mine");
    expect(await catchUp(ctx)).toEqual({ state: "refused", commits: 0, why: "ahead" });
  });

  test.each(["read-tree", "update-ref"])(
    "stopped at %s, a second press finishes it",
    async (step) => {
      const sent = {
        "about/page.yaml": "title: About me, again\n",
        "fresh/page.yaml": "title: F\n",
      };
      merged(sent, { "apps/web/code.ts": "export const x = 1;\n" });
      published(sent);
      write(repo.content, { "blog/page.yaml": "title: Blog, mine\n" });
      const failing: Runner = async (program, args, options) =>
        args[0] === step ? { code: 1, out: "", err: "stopped" } : repo.run(program, args, options);
      await expect(catchUp({ ...ctx, run: failing }, { write: true, fetch: true })).rejects.toThrow(
        /stopped/,
      );
      expect(read("about/page.yaml")).toBe(sent["about/page.yaml"]);
      expect(existsSync(join(repo.root, ".git", "index.manage"))).toBe(false);
      expect(await catchUp(ctx, { write: true, fetch: true })).toEqual({
        state: "done",
        commits: 1,
      });
      expect(status()).toBe(" M apps/web/src/content/blog/page.yaml\n");
      expect(read("fresh/page.yaml")).toBe("title: F\n");
    },
  );

  test("git can't reach GitHub: it says so and changes nothing", async () => {
    git(repo.root, "remote", "set-url", "origin", join(tmpdir(), "no-such-origin.git"));
    await expect(catchUp(ctx, { write: true, fetch: true })).rejects.toThrow(/git fetch/);
    writeFileSync(here("blog/page.yaml"), "title: Blog\n");
    expect(status()).toBe("");
  });
});
