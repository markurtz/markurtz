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
  liveTextsOf,
  namesPage,
  planPublish,
  publish,
  type PublishContext,
  standingOf,
  takeBack,
  titleOf,
} from "../../../src/site/publish.ts";
import { stagedIn } from "../../../src/site/stage.ts";
import { followDev } from "../../../src/shared/dev.ts";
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
const ghAnswers = (open: { number: number; url: string; state: string }[] = []) =>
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

// Each test runs real git in a repository of its own, a few dozen commands, so it gets the time
// that takes on a busy machine; one that still runs out ends on its own repository first.
vi.setConfig({ testTimeout: 30_000 });

afterEach(async () => {
  await repo.quiet();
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
      blobs: expect.objectContaining({
        [`${PREFIX}/page.yaml`]: expect.stringMatching(/^[0-9a-f]{40}$/),
      }),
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
    // The Use of AI boxes are Mark's to tick on the pull request.
    expect(create?.input).toContain("- [ ] No AI tools were used");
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
    const seven = { number: 7, url: "https://github.com/markurtz/markurtz/pull/7" };
    ghAnswers([{ ...seven, state: "OPEN" }]);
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
    // Nothing new since: said, and nothing pushed.
    await expect(publish(ctxOf(), all)).rejects.toThrow(/on its way already, in pull request #7/);
    // The day's pull request merged: no open one, so the next Publish starts the day's second branch.
    ghAnswers([{ ...seven, state: "MERGED" }]);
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
    write(repo.content, {
      "about/page.yaml": "title: About me\n",
      [`${TALK}/media.yaml`]: RECORD(1),
    });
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
    await expect(publish(today, all)).rejects.toThrow(
      /git push --quiet failed.*The pictures sent are on the host; Publish again to finish$/s,
    );
    expect(repo.gh.some((g) => g.args[1] === "create")).toBe(false);
    // Publish again, the push let through: nothing is sent twice, and the pull request opens.
    rmSync(join(repo.origin, "hooks", "pre-receive"));
    const done = await publish(today, all);
    expect(done.uploaded.sent).toEqual([]);
    expect(done.opened).toBe(true);
    expect(repo.gh.some((g) => g.args[1] === "create")).toBe(true);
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

/** A page whose page.yaml came or went. */
const gone = (title: string, how: "added" | "removed") => ({
  folder: "x",
  title,
  files: [{ file: "x/page.yaml", how }],
});

/** A stand-in gh whose deploy names a later merge, compared with this one as `status`. */
const later = (status: string) =>
  repo.answer((args) => {
    if (args[1] === "view")
      return { out: JSON.stringify({ state: "MERGED", mergeCommit: { oid: "abc1234" } }) };
    if (String(args[1]).includes("/compare/abc1234...def5678"))
      return { out: JSON.stringify({ status }) };
    if (String(args[1]).includes("/statuses"))
      return { out: JSON.stringify([{ description: "Live content def5678" }]) };
    if (args[0] === "api") return { out: JSON.stringify([{ id: 1 }]) };
    return undefined;
  });

/** A stand-in gh that answers a pull request view and the deploys and their statuses. */
const answer = (view: unknown, deploys: unknown[] = [], statuses: unknown[] = []) =>
  repo.answer((args) => {
    if (args[1] === "view") return { out: JSON.stringify(view) };
    if (args[0] === "api" && String(args[1]).includes("/statuses"))
      return { out: JSON.stringify(statuses) };
    if (args[0] === "api") return { out: JSON.stringify(deploys) };
    return undefined;
  });

describe("what Publish leaves alone", { tags: ["smoke"] }, () => {
  test("a page main changed since this checkout took it stays as main has it; changed on both sides, it waits", async () => {
    // Another pull request retitles About on main; here only Home is edited.
    const other = join(repo.root, "..", "other");
    git(join(repo.root, ".."), "clone", "--quiet", repo.origin, other);
    write(join(other, PREFIX), { "about/page.yaml": "title: About, from main\n" });
    git(
      other,
      "-c",
      "user.name=A",
      "-c",
      "user.email=a@b",
      "commit",
      "--quiet",
      "-am",
      "content: about",
    );
    git(other, "push", "--quiet", "origin", "HEAD:main");
    write(repo.content, { "page.yaml": "title: Home, here\n" });
    await publish(ctxOf(), all);
    git(repo.root, "fetch", "--quiet", "origin");
    expect(changedOn("content/2026-12-23")).toEqual([`${PREFIX}/page.yaml`]);
    expect(git(repo.root, "show", `origin/content/2026-12-23:${PREFIX}/about/page.yaml`)).toBe(
      "title: About, from main\n",
    );
    // Now About is edited here too: a clash, refused with what to do.
    write(repo.content, { "about/page.yaml": "title: About, here\n" });
    const plan = await planPublish(ctxOf(), all);
    expect(plan.clashes).toEqual(["about/page.yaml"]);
    expect(
      plan.changes.flatMap((p) => p.files).find((f) => f.file === "about/page.yaml"),
    ).toMatchObject({ clash: true });
    await expect(publish(ctxOf(), all)).rejects.toThrow(
      /main changed about\/page\.yaml too.*git pull/,
    );
    // Main's copy is one this machine published: no clash.
    const blob = git(repo.root, "rev-parse", `origin/main:${PREFIX}/about/page.yaml`).trim();
    const ours = {
      ...ctxOf(),
      ours: (p: string) => new Set(p.endsWith("about/page.yaml") ? [blob] : []),
    };
    expect((await planPublish(ours, all)).clashes).toEqual([]);
  });

  test("refuses from a checkout whose code isn't live's: its content would go onto other code", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    expect((await planPublish(ctxOf(), all)).code).toEqual([]);
    // Code edited and not committed is no commit's: Publish never sends it.
    write(repo.root, { "apps/web/src/lib/new.ts": "export {};\n", "apps/web/x.ts": "1;\n" });
    git(repo.root, "add", "apps/web/src/lib/new.ts", "apps/web/x.ts");
    expect((await planPublish(ctxOf(), all)).code).toEqual([]);
    // Committed, as on a branch of other code: refused, and no branch is pushed.
    git(repo.root, "-c", "user.name=A", "-c", "user.email=a@b", "commit", "--quiet", "-m", "code");
    const plan = await planPublish(ctxOf(), all);
    expect(plan.code).toEqual(["apps/web/src/lib/new.ts", "apps/web/x.ts"]);
    await expect(publish(ctxOf(), all)).rejects.toThrow(
      /this checkout's code differs from what's live \(.+ and 1 more\): Publish from a checkout of main/,
    );
    git(repo.root, "fetch", "--quiet", "origin");
    expect(git(repo.root, "branch", "-r")).not.toMatch(/content\//);
  });

  test("with Dev on, says so and refuses before it reaches GitHub or the host", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    expect((await planPublish(ctxOf(), all)).dev).toBe(false);
    const putBack = followDev(() => true);
    try {
      expect((await planPublish(ctxOf(), all)).dev).toBe(true);
      const before = repo.calls.length;
      await expect(publish(ctxOf(), all)).rejects.toThrow(
        "Dev is on, and publishing would change the live site",
      );
      expect(repo.calls.slice(before)).toEqual([]);
    } finally {
      putBack();
    }
  });

  test("sends what Changes showed, at those versions, or nothing", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    const shown = (await planPublish(ctxOf(), all)).changes.flatMap((p) =>
      p.files.map((f) => ({ file: f.file, stamp: f.stamp })),
    );
    write(repo.content, { "about/page.yaml": "title: About me, later\n" });
    await expect(publish(ctxOf(), all, {}, shown)).rejects.toThrow(
      /Changes moved since you looked/,
    );
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    expect((await publish(ctxOf(), all, {}, shown)).files).toEqual([`${PREFIX}/about/page.yaml`]);
  });

  test("a day's branch whose pull request couldn't open gets one; a refused auto-merge is said", async () => {
    write(repo.content, { "about/page.yaml": "title: About me\n" });
    repo.answer((args) =>
      args[1] === "create"
        ? { code: 1, err: "GraphQL: rate limited" }
        : args[1] === "list"
          ? { out: "[]" }
          : undefined,
    );
    await expect(publish(ctxOf(), all)).rejects.toThrow(/gh pr create failed/);
    repo.answer((args) => {
      if (args[1] === "list") return { out: "[]" };
      if (args[1] === "create") return { out: "https://github.com/markurtz/markurtz/pull/8\n" };
      if (args[1] === "merge") return { code: 1, err: "Pull request is in clean status" };
      return undefined;
    });
    const done = await publish(ctxOf(), all);
    expect(done).toMatchObject({ branch: "content/2026-12-23", number: 8, opened: true });
    expect(done.unmerged).toMatch(/clean status/);
  });

  test("a page at a time: only its files and pictures go; the rest stay here for later", async () => {
    write(repo.content, {
      "about/page.yaml": "title: About me\n",
      [`${TALK}/media.yaml`]: RECORD(1),
      "page.yaml": "title: Mark Kurtz\nsummary: Hello.\n",
    });
    stage(`${TALK}/01/480-0a1b2c30.webp`);
    const plan = await planPublish(ctxOf(), all);
    const talk = plan.changes.filter((p) => p.folder === TALK);
    const shown = talk.flatMap((p) => p.files.map((f) => ({ file: f.file, stamp: f.stamp })));
    const done = await publish(ctxOf(), all, {}, shown);
    expect(done.files).toEqual([`${PREFIX}/${TALK}/media.yaml`]);
    expect(done.folders).toEqual([TALK]);
    expect(done.title).toBe("content: update A talk");
    expect(done.uploaded.sent).toEqual([`${TALK}/01/480-0a1b2c30.webp`]);
    git(repo.root, "fetch", "--quiet", "origin");
    expect(changedOn("content/2026-12-23")).toEqual([`${PREFIX}/${TALK}/media.yaml`]);
    // Home and About wait here, as they were.
    expect(readFileSync(join(repo.content, "about/page.yaml"), "utf8")).toBe("title: About me\n");
  });

  test("a page goes whole, with the settings it uses and the new page it points at", async () => {
    write(repo.content, {
      "site.yaml": "labels:\n  media:\n    what: [Penguins]\n",
      [`${TALK}/page.yaml`]:
        "title: A talk\ndate: 2026-10\ntags: [Penguins]\nsummary: See /lab/new/\n",
      "lab/new/page.yaml": "title: New\n",
    });
    const plan = await planPublish(ctxOf(), all);
    expect(plan.ties).toEqual([
      { page: TALK, needs: null, why: "settings" },
      { page: TALK, needs: "lab/new", why: "page" },
    ]);
    const only = (folder: string | undefined) =>
      plan.changes
        .filter((p) => p.folder === folder)
        .flatMap((p) => p.files.map((f) => ({ file: f.file, stamp: f.stamp })));
    await expect(publish(ctxOf(), all, {}, only(TALK))).rejects.toThrow(
      /the site's settings and New must go too/,
    );
    // Half a page is a page that moved since it was shown.
    await expect(
      publish(ctxOf(), all, {}, [{ file: "nowhere/page.yaml", stamp: "x" }]),
    ).rejects.toThrow(/Changes moved/);
    const done = await publish(ctxOf(), all, {}, [
      ...only(TALK),
      ...only(undefined),
      ...only("lab/new"),
    ]);
    expect(done.files.toSorted()).toEqual(
      [
        `${PREFIX}/${TALK}/page.yaml`,
        `${PREFIX}/lab/new/page.yaml`,
        `${PREFIX}/site.yaml`,
      ].toSorted(),
    );
  });

  test("a page moved or taken away goes with the pages that stop naming it, and values dropped", async () => {
    // Live has About pointing at the talk, and a recipe using a tag the settings list.
    write(repo.content, {
      "about/page.yaml": "title: About\nsummary: See /professional/speaking/a-talk/\n",
      "site.yaml": "labels:\n  media:\n    what: [Penguins]\n",
      "lab/recipes/stew/page.yaml": "title: Stew\ntags: [Penguins]\n",
    });
    git(repo.root, "add", "-A");
    git(repo.root, "commit", "--quiet", "-m", "live");
    git(repo.root, "push", "--quiet", "origin", "HEAD:main");
    git(repo.root, "fetch", "--quiet", "origin");
    // Here: the talk moved to b-talk (About now names it there), and Penguins is dropped.
    rmSync(join(repo.content, TALK), { recursive: true });
    write(repo.content, {
      "professional/speaking/b-talk/page.yaml": "title: A talk\ndate: 2026-10\n",
      "about/page.yaml": "title: About\nsummary: See /professional/speaking/b-talk/\n",
      "site.yaml": "labels:\n  media:\n    what: []\n",
      "lab/recipes/stew/page.yaml": "title: Stew\n",
    });
    const plan = await planPublish(ctxOf(), () => [
      "",
      "about",
      "professional/speaking/b-talk",
      "lab/recipes/stew",
    ]);
    expect(plan.ties).toEqual(
      expect.arrayContaining([
        { page: "about", needs: "professional/speaking/b-talk", why: "page" },
        { page: null, needs: "lab/recipes/stew", why: "drops" },
        { page: TALK, needs: "about", why: "stops" },
        { page: TALK, needs: "professional/speaking/b-talk", why: "moved" },
        { page: "professional/speaking/b-talk", needs: TALK, why: "moved" },
      ]),
    );
    const only = (folder: string | undefined) =>
      plan.changes
        .filter((p) => p.folder === folder)
        .flatMap((p) => p.files.map((f) => ({ file: f.file, stamp: f.stamp })));
    // Half of the move alone is refused, and so are the settings without the recipe.
    await expect(publish(ctxOf(), all, {}, only(TALK))).rejects.toThrow(/must go too/);
    await expect(publish(ctxOf(), all, {}, only(undefined))).rejects.toThrow(/Stew must go too/);
  });

  test("a page is named by its address as pages write it, without the slash, and only whole", async () => {
    write(repo.content, {
      "page.yaml": `title: Mark Kurtz\nbody:\n  - cards: [/${TALK}, /lab/bed-frame]\n`,
      "lab/bed/page.yaml": "title: Bed\n",
      "lab/bed-frame/page.yaml": "title: Bed frame\n",
    });
    git(repo.root, "add", "-A");
    git(repo.root, "commit", "--quiet", "-m", "live");
    git(repo.root, "push", "--quiet", "origin", "HEAD:main");
    git(repo.root, "fetch", "--quiet", "origin");
    // Here the talk and the bed are taken away; Home stops naming the talk, and still names the frame.
    rmSync(join(repo.content, TALK), { recursive: true });
    rmSync(join(repo.content, "lab/bed"), { recursive: true });
    write(repo.content, { "page.yaml": "title: Mark Kurtz\nbody:\n  - cards: [/lab/bed-frame]\n" });
    const plan = await planPublish(ctxOf(), () => ["", "about", "lab/bed-frame"]);
    expect(plan.ties).toContainEqual({ page: TALK, needs: "", why: "stops" });
    expect(plan.ties.filter((t) => t.page === "lab/bed")).toEqual([]);
  });

  test("a page's address names it whole, with or without its slash; Home's is named by none", () => {
    expect(namesPage(["/lab/bed"], "lab/bed")).toBe(true);
    expect(namesPage(["See /lab/bed/ first"], "lab/bed")).toBe(true);
    expect(namesPage(["/lab/bed-frame", "/lab/bed.jpg", "/lab/beds"], "lab/bed")).toBe(false);
    expect(namesPage(["lab/bed"], "lab/bed")).toBe(true);
    expect(namesPage(["/", "/lab/bed"], "")).toBe(false);
  });

  test("a page file live has that doesn't read names nothing", async () => {
    const texts = await liveTextsOf(
      { run: async () => ({ code: 0, out: "title: [\n", err: "" }), content: "", prefix: PREFIX },
      [
        { folder: "a", title: "A", files: [{ file: "a/page.yaml", how: "changed" }] },
        { folder: undefined, title: "site.yaml", files: [{ file: "site.yaml", how: "changed" }] },
      ],
    );
    expect(texts).toEqual(new Map([["a/page.yaml", new Set()]]));
  });

  test("a draft with facts still to confirm stays here until they are filled in", async () => {
    write(repo.content, {
      "about/page.yaml": "title: About me\n",
      "lab/new/page.yaml": 'title: New\ndraft: true\nsummary: "[confirm the summary]"\n',
    });
    const held = { row: "details", message: "Summary is still to fill in", warn: true as const };
    const plan = await planPublish(
      { ...ctxOf(), checks: (f) => (f === "lab/new" ? [held] : []) },
      () => [...all(), "lab/new"],
    );
    expect(plan.unfilled).toEqual(["lab/new"]);
    // It says so once, under Fill in first: not as a held mark that goes live.
    expect(plan.warnings).toEqual([]);
    const draft = plan.changes
      .filter((p) => p.folder === "lab/new")
      .flatMap((p) => p.files.map((f) => ({ file: f.file, stamp: f.stamp })));
    await expect(publish(ctxOf(), all, {}, draft)).rejects.toThrow(/fill in New first/);
    // With nothing chosen, Publish takes everything but the draft.
    expect((await publish(ctxOf(), all)).files).toEqual([`${PREFIX}/about/page.yaml`]);
  });

  test("a page that comes or goes checks every page; Settings too", async () => {
    write(repo.content, { "lab/new/page.yaml": "title: New\n" });
    const seen: string[] = [];
    await planPublish({ ...ctxOf(), checks: (f) => (seen.push(f), []) }, all);
    expect(seen).toEqual(all());
  });
});

describe("the pull request's words", { tags: ["smoke"] }, () => {
  test("its title names up to two pages, then how many more", () => {
    expect(titleOf([page("A")])).toBe("content: update A");
    expect(titleOf([page("A"), page("B")])).toBe("content: update A and B");
    expect(titleOf([page("A"), page("B"), page("C"), page("D")])).toBe(
      "content: update A, B and 2 more pages",
    );
    expect(titleOf([gone("Chili", "removed")])).toBe("content: remove Chili");
    expect(titleOf([gone("Chili", "added"), gone("Stew", "added")])).toBe(
      "content: add Chili and Stew",
    );
    expect(titleOf([gone("Chili", "added"), page("Stew")])).toBe("content: update Chili and Stew");
    const long = titleOf([page("A".repeat(50)), page("B".repeat(50))]);
    expect(long.length).toBeLessThanOrEqual(72);
    expect(long.endsWith("…")).toBe(true);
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
      { state: "MERGED", mergeCommit: { oid: "abc1234" } },
      [{ id: 1 }],
      [{ description: "Live content abc1234" }],
    );
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: true });
    answer(
      { state: "MERGED", mergeCommit: { oid: "abc1234" } },
      [{ id: 1 }],
      [{ description: "Deploying" }],
    );
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: false });
    // Deployed with a later merge that holds it: live too; one that doesn't hold it isn't.
    later("ahead");
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: true });
    later("diverged");
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: false });
    answer({ state: "MERGED", mergeCommit: null });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "merged", live: false });
    answer({ state: "CLOSED" });
    expect(await standingOf(ctxOf(), 7)).toEqual({ state: "closed" });
  });
});

/** A Publish that went live: About changed and a page added, merged into main as `merged`. */
const live = (): string => {
  write(repo.content, {
    "about/page.yaml": "title: About me\n",
    "lab/new/page.yaml": "title: New\n",
  });
  git(repo.root, "add", "-A");
  git(repo.root, "commit", "--quiet", "-m", "content: update About");
  git(repo.root, "push", "--quiet", "origin", "HEAD:main");
  git(repo.root, "fetch", "--quiet", "origin");
  return git(repo.root, "rev-parse", "HEAD").trim();
};
/** A Publish that went live, made now, by its commit. */
const liveSha = (): string => {
  write(repo.content, { "about/page.yaml": "title: About, sent\n" });
  git(repo.root, "commit", "--quiet", "-am", "content: about");
  git(repo.root, "push", "--quiet", "origin", "HEAD:main");
  return git(repo.root, "rev-parse", "HEAD").trim();
};
/** The stand-in gh: the pull request as `state`, and any take back's own pull requests. */
const gh = (state: string, merged: string | undefined, open: unknown[] = []) =>
  repo.answer((args) => {
    if (args[0] === "pr" && args[1] === "view")
      return {
        out: JSON.stringify({
          state,
          title: "content: update About",
          mergeCommit: merged ? { oid: merged } : null,
        }),
      };
    if (args[0] === "pr" && args[1] === "list") return { out: JSON.stringify(open) };
    if (args[0] === "pr" && args[1] === "create")
      return { out: "https://github.com/markurtz/markurtz/pull/8\n" };
    return undefined;
  });

describe("take back", { tags: ["smoke"] }, () => {
  test("opens a pull request that puts each file back as it was, for Mark to merge", async () => {
    gh("MERGED", live());
    const back = await takeBack(ctxOf(), 5);
    expect(back).toEqual({
      number: 8,
      url: "https://github.com/markurtz/markurtz/pull/8",
      title: "Take back: content: update About",
      folders: ["about", "lab/new"],
    });
    expect(changedOn("content/take-back-5")).toEqual([
      `${PREFIX}/about/page.yaml`,
      `${PREFIX}/lab/new/page.yaml`,
    ]);
    expect(git(repo.root, "show", `origin/content/take-back-5:${PREFIX}/about/page.yaml`)).toBe(
      "title: About\n",
    );
    // This copy keeps its files; it never sets auto-merge.
    expect(readFileSync(join(repo.content, "about/page.yaml"), "utf8")).toBe("title: About me\n");
    expect(repo.gh.some((c) => c.args.includes("--auto"))).toBe(false);
    const body = repo.gh.find((c) => c.args[1] === "create")?.input ?? "";
    expect(body).toContain("Takes back #5");
    // Asked again while that one is open: it says where it is.
    gh("MERGED", git(repo.root, "rev-parse", "HEAD").trim(), [
      { number: 8, url: "u", state: "OPEN" },
    ]);
    await expect(takeBack(ctxOf(), 5)).rejects.toThrow(/on its way already, in pull request #8/);
    // Closed, a later one goes beside it.
    gh("MERGED", git(repo.root, "rev-parse", "HEAD").trim(), [
      { number: 8, url: "u", state: "CLOSED" },
    ]);
    await takeBack(ctxOf(), 5);
    expect(changedOn("content/take-back-5-2")).toHaveLength(2);
  });

  test("refused when not live, when it changed no page, or when main changed its files since", async () => {
    gh("OPEN", undefined);
    await expect(takeBack(ctxOf(), 5)).rejects.toThrow(/isn't live: close it on GitHub instead/);
    const offline: PublishContext = {
      ...ctxOf(),
      run: async (cmd, args) =>
        cmd === "git" && args[0] === "fetch"
          ? { code: 128, out: "", err: "no network" }
          : repo.run(cmd, args),
    };
    await expect(takeBack(offline, 5)).rejects.toThrow(/couldn't reach GitHub to fetch main/);
    repo.answer((args) =>
      args[1] === "view"
        ? { out: JSON.stringify({ state: "MERGED", title: "t", mergeCommit: { oid: liveSha() } }) }
        : args[1] === "create"
          ? { out: "something else\n" }
          : args[1] === "list"
            ? { out: "[]" }
            : undefined,
    );
    await expect(takeBack(ctxOf(), 4)).rejects.toThrow(/gh pr create named no pull request/);
    write(repo.root, { "notes.md": "code\n" });
    git(repo.root, "add", "-A");
    git(repo.root, "commit", "--quiet", "-m", "docs: notes");
    git(repo.root, "push", "--quiet", "origin", "HEAD:main");
    gh("MERGED", git(repo.root, "rev-parse", "HEAD").trim());
    await expect(takeBack(ctxOf(), 6)).rejects.toThrow(/changed no page/);
    const merged = live();
    write(repo.content, { "about/page.yaml": "title: About, later\n" });
    git(repo.root, "commit", "--quiet", "-am", "content: later");
    git(repo.root, "push", "--quiet", "origin", "HEAD:main");
    gh("MERGED", merged);
    await expect(takeBack(ctxOf(), 5)).rejects.toThrow(
      "about/page.yaml changed on main since: take it back by hand",
    );
  });
});
