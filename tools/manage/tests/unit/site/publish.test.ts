// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Publish on a scratch repository with a stand-in gh: the staged pictures go up first, then the
// changed content files alone are committed over main to content/<day> and a content: pull
// request opens with auto-merge. The branch checked out, git's index and other files stay as they
// were; a failing check, no network, no gh, a refused push or a failed upload stop it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Failed } from "../../../src/site/checks.ts";
import { RunError } from "../../../src/site/git.ts";
import {
  bodyOf,
  planPublish,
  publish,
  type PublishContext,
  standingOf,
  titleOf,
} from "../../../src/site/publish.ts";
import { stagedIn } from "../../../src/site/stage.ts";
import { InputError } from "../../../src/shared/job.ts";
import { localStorage, type Storage } from "../../../src/storage.ts";
import { git, PREFIX, RECORD, type Repo, scratchRepo, TALK, write } from "../../helpers/repo.ts";

const START = {
  "page.yaml": "title: Mark Kurtz\nsummary: Hi.\n",
  "site.yaml": "labels: {}\n",
  [`${TALK}/page.yaml`]: "title: A talk\ndate: 2026-10\n",
  [`${TALK}/media.yaml`]: RECORD(0),
  "about/page.yaml": "title: About\n",
};
const DAY = new Date(2026, 11, 23, 9, 0);

let repo: Repo;
let staged: string;
let hostDir: string;
let failed: Failed[];

/** A Publish context over the scratch repository. */
const ctxOf = (host: Storage = localStorage(hostDir)): PublishContext => ({
  run: repo.run,
  root: repo.root,
  content: repo.content,
  prefix: PREFIX,
  host,
  staged,
  checks: () => failed,
  now: () => DAY,
});
const all = () => ["", "about", TALK];

/** A stand-in gh with no pull requests at first: create gives #7, the rest succeed. */
const ghAnswers = (open: { number: number; url: string }[] = []) =>
  repo.answer((args) => {
    if (args[0] === "pr" && args[1] === "list") return { out: JSON.stringify(open) };
    if (args[0] === "pr" && args[1] === "create")
      return { out: "Creating pull request\nhttps://github.com/markurtz/markurtz/pull/7\n" };
    return undefined;
  });

/** Stages a copy by its key. */
const stage = (key: string): void => {
  mkdirSync(dirname(join(staged, key)), { recursive: true });
  writeFileSync(join(staged, key), key);
};

/** The files a branch changes from main. */
const changedOn = (branch: string): string[] =>
  git(repo.root, "diff", "--name-only", "origin/main", `origin/${branch}`)
    .trim()
    .split("\n")
    .filter(Boolean);

beforeEach(() => {
  repo = scratchRepo(START);
  staged = mkdtempSync(join(tmpdir(), "manage-staged-"));
  hostDir = mkdtempSync(join(tmpdir(), "manage-host-"));
  failed = [];
  vi.stubEnv("MEDIA_SITE", join(repo.root, "apps/web"));
  ghAnswers();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("publish", { tags: ["smoke"] }, () => {
  test("uploads first, commits only content to content/<day>, opens a content: PR with auto-merge", async () => {
    // Other work in the repository: code edits, a staged index, an untracked file, a branch of its own.
    git(repo.root, "switch", "--quiet", "-c", "feat/code");
    write(repo.root, { "apps/web/package.json": '{ "edited": true }\n', "notes.txt": "mine\n" });
    git(repo.root, "add", "apps/web/package.json");
    write(repo.content, {
      "page.yaml": "title: Mark Kurtz\nsummary: Hello.\n",
      [`${TALK}/media.yaml`]: RECORD(1),
      "lab/recipes/biscuits/page.yaml": "title: Biscuits\n",
    });
    stage(`${TALK}/01/480-0a1b2c30.webp`);
    stage("studio/albums/gone/01/480-99999999.webp");
    const head = git(repo.root, "rev-parse", "HEAD");
    const index = git(repo.root, "diff", "--cached");
    const done = await publish(ctxOf(), all);
    expect(done).toEqual({
      branch: "content/2026-12-23",
      number: 7,
      url: "https://github.com/markurtz/markurtz/pull/7",
      title: expect.stringMatching(/^content: update /),
      folders: expect.arrayContaining(["", TALK]),
      opened: true,
      uploaded: {
        sent: [`${TALK}/01/480-0a1b2c30.webp`],
        dropped: ["studio/albums/gone/01/480-99999999.webp"],
        lost: ["studio/albums/gone"],
      },
      files: [
        `${PREFIX}/page.yaml`,
        `${PREFIX}/lab/recipes/biscuits/page.yaml`,
        `${PREFIX}/${TALK}/media.yaml`,
      ],
    });
    expect(readFileSync(join(hostDir, `${TALK}/01/480-0a1b2c30.webp`), "utf8")).toContain("480");
    expect(await stagedIn(staged)).toEqual([]);
    // The upload came before the push, and the push before the pull request.
    const order = repo.calls.filter((c) => /git push|gh pr create|gh pr merge/.test(c));
    expect(order).toEqual(["git push --quiet", "gh pr create", "gh pr merge"]);
    git(repo.root, "fetch", "--quiet", "origin");
    expect(changedOn("content/2026-12-23").toSorted()).toEqual(done.files.toSorted());
    expect(git(repo.root, "log", "-1", "--format=%s%n%an <%ae>", "origin/content/2026-12-23")).toBe(
      "content: update Mark Kurtz, Biscuits and 1 more page\nMark Kurtz <12499095+markurtz@users.noreply.github.com>\n",
    );
    // Nothing of the work here moved.
    expect(git(repo.root, "rev-parse", "HEAD")).toBe(head);
    expect(git(repo.root, "branch", "--show-current").trim()).toBe("feat/code");
    expect(git(repo.root, "diff", "--cached")).toBe(index);
    expect(readFileSync(join(repo.root, "notes.txt"), "utf8")).toBe("mine\n");
    const create = repo.gh.find((g) => g.args[1] === "create");
    expect(create?.args).toEqual([
      "pr",
      "create",
      "--base",
      "main",
      "--head",
      "content/2026-12-23",
      "--title",
      "content: update Mark Kurtz, Biscuits and 1 more page",
      "--body-file",
      "-",
    ]);
    expect(create?.input).toMatch(
      /## Description\n\nPublished from the Site manager\.\n\n- Mark Kurtz \(\/\): page\.yaml changed\n/,
    );
    expect(create?.input).toContain("- [x] Content (words)");
    expect(create?.input).toContain("- [x] No AI tools were used");
    expect(create?.input).toContain("- [ ] Fix");
    expect(repo.gh.find((g) => g.args[1] === "merge")?.args).toEqual([
      "pr",
      "merge",
      "7",
      "--auto",
      "--squash",
    ]);
  });

  test("a second Publish adds to the day's open pull request; after it merged, the next takes -2", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    await publish(ctxOf(), all);
    ghAnswers([{ number: 7, url: "https://github.com/markurtz/markurtz/pull/7" }]);
    write(repo.content, { "about/page.yaml": "title: About me, again\n" });
    const again = await publish(ctxOf(), all);
    expect(again).toMatchObject({ branch: "content/2026-12-23", number: 7, opened: false });
    expect(repo.gh.filter((g) => g.args[1] === "create")).toHaveLength(1);
    git(repo.root, "fetch", "--quiet", "origin");
    const parents = git(repo.root, "log", "-1", "--format=%P", "origin/content/2026-12-23")
      .trim()
      .split(" ");
    expect(parents).toHaveLength(2);
    expect(
      git(repo.root, "show", "origin/content/2026-12-23:apps/web/src/content/about/page.yaml"),
    ).toBe("title: About me, again\n");
    // The day's pull request merged: no open one, so the next Publish starts the day's second branch.
    ghAnswers([]);
    rmSync(join(repo.content, "about/page.yaml"));
    const third = await publish(ctxOf(), all);
    expect(third.branch).toBe("content/2026-12-23-2");
    git(repo.root, "fetch", "--quiet", "origin");
    expect(changedOn("content/2026-12-23-2")).toEqual([`${PREFIX}/about/page.yaml`]);
    expect(
      git(repo.root, "ls-tree", "--name-only", "origin/content/2026-12-23-2", `${PREFIX}/about/`),
    ).toBe("");
  });

  test("refuses with nothing to publish, or while a check fails; held marks only warn", async () => {
    await expect(publish(ctxOf(), all)).rejects.toThrow(/nothing differs from what's live/);
    write(repo.content, { "about/page.yaml": "title: About ⟦me⟧\n" });
    stage(`${TALK}/01/480-0a1b2c30.webp`);
    failed = [
      { row: "details", message: "summary: needed" },
      { row: "details", message: "line 1: ⟦me⟧ is held", warn: true },
    ];
    const plan = await planPublish(ctxOf(), all);
    const at = { page: "about", address: "/about/", title: "About ⟦me⟧" };
    expect(plan.failed).toEqual([{ row: "details", message: "summary: needed", ...at }]);
    expect(plan.warnings).toEqual([
      { row: "details", message: "line 1: ⟦me⟧ is held", warn: true, ...at },
    ]);
    await expect(publish(ctxOf(), all)).rejects.toThrow(
      /fix this check first: About ⟦me⟧: summary: needed/,
    );
    expect(await stagedIn(staged)).toHaveLength(1);
    expect(repo.calls.some((c) => c.startsWith("git push"))).toBe(false);
    failed = [
      { row: "details", message: "a" },
      { row: "body.1", message: "b" },
    ];
    await expect(publish(ctxOf(), all)).rejects.toThrow(/fix these 2 checks first/);
    write(repo.content, { "page.yaml": "title: Home\n" });
    failed = [{ row: "details", message: "summary: needed" }];
    await expect(
      publish({ ...ctxOf(), checks: (f) => (f === "" ? failed : []) }, all),
    ).rejects.toThrow(/first: Home: summary: needed/);
    // The settings changed: every page is checked.
    write(repo.content, { "site.yaml": "labels: { a: 1 }\n" });
    failed = [];
    const seen: string[] = [];
    await planPublish({ ...ctxOf(), checks: (f) => (seen.push(f), []) }, all);
    expect(seen).toEqual(all());
  });

  test("stops before anything is sent with no network or no gh, and a refused push after the upload", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    stage(`${TALK}/01/480-0a1b2c30.webp`);
    repo.answer((args) => (args[0] === "auth" ? { code: 127, err: "spawn gh ENOENT" } : undefined));
    await expect(publish(ctxOf(), all)).rejects.toThrow(/gh isn't signed in/);
    expect(await stagedIn(staged)).toHaveLength(1);
    ghAnswers();
    git(repo.root, "remote", "set-url", "origin", join(repo.root, "nowhere.git"));
    const offline = publish(ctxOf(), all);
    await expect(offline).rejects.toBeInstanceOf(RunError);
    await expect(publish(ctxOf(), all)).rejects.toThrow(/couldn't reach GitHub/);
    git(repo.root, "remote", "set-url", "origin", repo.origin);
    writeFileSync(join(repo.origin, "hooks", "pre-receive"), "#!/bin/sh\necho no >&2\nexit 1\n", {
      mode: 0o755,
    });
    // Today's date, from this machine's clock.
    const { now: _, ...today } = ctxOf();
    await expect(publish(today, all)).rejects.toThrow(/git push --quiet failed/);
    expect(repo.gh.some((g) => g.args[1] === "create")).toBe(false);
  });

  test("a pull request gh doesn't name stops it", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    repo.answer((args) => (args[0] === "pr" && args[1] === "list" ? { out: "[]" } : { out: "" }));
    await expect(publish(ctxOf(), all)).rejects.toThrow(/named no pull request/);
  });

  test("a failed upload stops it before anything is committed", async () => {
    write(repo.content, { [`${TALK}/media.yaml`]: RECORD(1) });
    stage(`${TALK}/01/480-0a1b2c30.webp`);
    const host: Storage = {
      ...localStorage(hostDir),
      put: async () => {
        throw new Error("R2 put failed: 503");
      },
    };
    await expect(publish(ctxOf(host), all)).rejects.toThrow(/503/);
    expect(await stagedIn(staged)).toHaveLength(1);
    expect(repo.calls.some((c) => c.startsWith("git push"))).toBe(false);
  });

  test("a change that undoes itself on main publishes nothing", async () => {
    // Live has moved since: main already holds what's here.
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    const ctx = ctxOf();
    const real = ctx.run;
    const stub: PublishContext = {
      ...ctx,
      run: async (program, args, options) =>
        program === "git" && args[0] === "write-tree"
          ? real("git", ["rev-parse", "origin/main^{tree}"], options)
          : real(program, args, options),
    };
    await expect(publish(stub, all)).rejects.toThrow(InputError);
  });
});

/** A page of a pull request's title. */
const page = (title: string) => ({ folder: "x", title, files: [] });

/** A stand-in gh that answers a pull request view and the deploys and their statuses. */
const answer = (view: unknown, deploys: unknown[] = [], statuses: unknown[] = []) =>
  repo.answer((args) => {
    if (args[1] === "view") return { out: JSON.stringify(view) };
    if (args[0] === "api" && String(args[1]).includes("/statuses"))
      return { out: JSON.stringify(statuses) };
    if (args[0] === "api") return { out: JSON.stringify(deploys) };
    return undefined;
  });

describe("the pull request's words", { tags: ["smoke"] }, () => {
  test("its title names up to two pages, then how many more", () => {
    expect(titleOf([page("A")])).toBe("content: update A");
    expect(titleOf([page("A"), page("B")])).toBe("content: update A and B");
    expect(titleOf([page("A"), page("B"), page("C"), page("D")])).toBe(
      "content: update A, B and 2 more pages",
    );
  });

  test("with no template, its body is the description alone", () => {
    expect(
      bodyOf(mkdtempSync(join(tmpdir(), "no-template-")), [
        { folder: undefined, title: "Settings", files: [{ file: "site.yaml", how: "changed" }] },
      ]),
    ).toBe("## Description\n\nPublished from the Site manager.\n\n- Settings: site.yaml changed\n");
  });
});

describe("where a published pull request stands", { tags: ["smoke"] }, () => {
  test("its checks, a failed one, its merge, the deploy that put it live, and closed", async () => {
    answer({
      state: "OPEN",
      statusCheckRollup: [
        { name: "CI result", conclusion: "SUCCESS" },
        { context: "Title and template", state: "PENDING" },
        { name: "skipped", conclusion: "SKIPPED" },
      ],
    });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "checking", passed: 2, running: 1 });
    answer({
      state: "OPEN",
      statusCheckRollup: [
        { name: "CI result", conclusion: "FAILURE" },
        { context: "x", state: "ERROR" },
        {},
      ],
    });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "failed", failed: ["CI result", "x"] });
    answer({ state: "OPEN" });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "checking", passed: 0, running: 0 });
    answer(
      { state: "MERGED", mergeCommit: { oid: "abc" } },
      [{ id: 1 }],
      [{ description: "Live content abc" }],
    );
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: true });
    answer(
      { state: "MERGED", mergeCommit: { oid: "abc" } },
      [{ id: 1 }],
      [{ description: "Deploying" }],
    );
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: false });
    answer({ state: "MERGED", mergeCommit: null });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: false });
    answer({ state: "CLOSED" });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "closed" });
  });
});
