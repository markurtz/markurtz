// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The production site's build: the newest release's code with main's content, in its own worktree,
// placed in the checkout's own build folder. What is live, from production's deploys;
// content that waits (held facts, or a build the released code can't make); the changed pages and
// the check of what workers.yml deployed; the waiting issue.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  buildRoot,
  changedContent,
  changedPages,
  checkLive,
  CLIENT_PAGE,
  contentChange,
  deployedShas,
  liveNote,
  main,
  MAX_DEPLOYS,
  MAX_PAGES,
  moveFolder,
  newestRelease,
  notedContent,
  noteLive,
  notice,
  overlayContent,
  sh,
  tryContent,
  WAITING_TITLE,
  waitingBody,
} from "../../../scripts/deploy.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { inDir, readIn, tempDir, tempRepo, writeIn } from "@markurtz/testing/fs";

/** A rename that fails with this error code. */
const failing = (code: string) => (): never => {
  throw Object.assign(new Error(code), { code });
};

describe("newestRelease", { tags: ["sanity"] }, () => {
  test("the first tag that isn't a prerelease", () => {
    expect(newestRelease("v2.0.0-rc.1\nv1.2.0\nv1.1.0\n")).toBe("v1.2.0");
    expect(newestRelease("v1.0.0-beta\n")).toBeUndefined();
    expect(newestRelease("")).toBeUndefined();
  });

  test("only a version is a release: a tag such as vnext sorts first and is never built", () => {
    expect(newestRelease("vnext\nv10\nv1.2\nv1.2.0.1\nv1.2.0\n")).toBe("v1.2.0");
    expect(newestRelease("vnext\nvalidated\n")).toBeUndefined();
  });
});

/** Runs git in a folder, as a test author. */
const git = (cwd: string, ...args: string[]): string =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=t@example.test",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();

/** Commits whatever is in the repo, and gives the commit. */
const commitAll = (cwd: string, message: string): string => {
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "--allow-empty", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

const TALK = "apps/web/src/content/talks/genai.yaml";
const PHOTO = "apps/web/src/content/media.yaml";

/**
 * A real repository: a release v1.0.0 whose code is `code: 1` and whose content is the talk's
 * first version, then main with the talk's second version. Its origin/main is main. Running mise
 * "builds" the site in apps/web/dist/: a page for the talk, titled after it, and the home page.
 * A build fails when the content holds `needs: new code`.
 */
const site = () => {
  const cwd = tempRepo({
    "apps/web/package.json": "{}",
    "apps/web/src/lib/code.ts": "export const code = 1;\n",
    [TALK]: "title: First\n",
    [PHOTO]: "jpeg",
  });
  const release = commitAll(cwd, "feat: first");
  git(cwd, "tag", "v1.0.0");
  writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 2;\n");
  writeIn(cwd, TALK, "title: Second\n");
  const head = commitAll(cwd, "content: the second title");
  git(cwd, "update-ref", "refs/remotes/origin/main", head);
  const built: string[] = [];
  const run: typeof sh = (cmd, args, opts) => {
    if (cmd !== "mise") return sh(cmd, args, { ...opts, capture: opts.capture ?? false });
    if (args[1] !== "build") return "";
    const talk = readFileSync(join(opts.cwd, TALK), "utf8");
    if (talk.includes("needs: new code")) throw new Error("the build failed");
    const title = /title: (.*)/.exec(talk)?.[1] ?? "";
    built.push(
      `${readFileSync(join(opts.cwd, "apps/web/src/lib/code.ts"), "utf8").trim()} ${title}`,
    );
    writeIn(opts.cwd, "apps/web/dist/index.html", "<title>Home</title>");
    writeIn(opts.cwd, "apps/web/dist/speaking/genai/index.html", `<title>${title}</title>`);
    return "";
  };
  return { cwd, tmp: tempDir(), run, built, release, head };
};

/** Runs commands, but every site build fails, as when the tools break. */
const brokenTools: typeof sh = (cmd, args, opts) => {
  if (cmd === "mise" && args[1] === "build") throw new Error("the tools broke");
  return cmd === "mise" ? "" : sh(cmd, args, { ...opts, capture: opts.capture ?? false });
};

/** A runner that also records each command, with the last part of the folder it ran in. */
const recording = (run: typeof sh) => {
  const calls: string[] = [];
  const recorded: typeof sh = (cmd, args, opts) => {
    calls.push(`${opts.cwd.split("/").pop()}: ${cmd} ${args.join(" ")}`);
    return run(cmd, args, opts);
  };
  return { run: recorded, calls };
};

describe("buildRoot", { tags: ["sanity"] }, () => {
  test("builds the newest release in its own worktree, set up there, and says so", () => {
    captureConsole();
    const { cwd, tmp, run: real, release, head } = site();
    withEnv({ GITHUB_STEP_SUMMARY: join(tmp, "summary.md") });
    git(cwd, "tag", "v1.1.0-rc.1");
    const { run, calls } = recording(real);
    expect(buildRoot({ run, cwd, tmp, live: release }).root).toBe("v1.0.0");
    expect(calls.filter((c) => /worktree|mise/.test(c))).toEqual([
      `${cwd.split("/").pop()}: git worktree add --detach ${join(tmp, "release")} v1.0.0`,
      "release: mise trust --yes",
      "release: mise run setup --block repo --block web",
      "release: mise run build --block web",
    ]);
    expect(readIn(tmp, "summary.md")).toBe(
      `- root: v1.0.0's code, ${head.slice(0, 7)}'s content\n- changed page: /speaking/genai/\n`,
    );
  });

  test("a code-only merge queued as a content deploy builds nothing when its content is live", () => {
    const printed = captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, head } = site();
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    const code = commitAll(cwd, "feat: code only");
    git(cwd, "update-ref", "refs/remotes/origin/main", code);
    expect(buildRoot({ run, cwd, tmp, live: head, contentOnly: true }).site).toBe(false);
    expect(built).toEqual([]);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(printed.log).toEqual([
      `::notice::Nothing to deploy: ${code.slice(0, 7)} changes no content since the live ${head.slice(0, 7)}`,
    ]);
    // A release's deploy of the same commit still builds: its code goes live.
    expect(buildRoot({ run, cwd, tmp, live: head }).site).toBe(true);
  });

  test("a release folder left in the scratch folder doesn't stop the next build", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release } = site();
    expect(buildRoot({ run, cwd, tmp, live: release }).site).toBe(true);
    writeIn(tmp, "release/left-behind.txt", "from the first run");
    expect(buildRoot({ run, cwd, tmp, live: release }).site).toBe(true);
    expect(built).toHaveLength(2);
    expect(existsSync(join(tmp, "release/left-behind.txt"))).toBe(false);
    // A folder that was never a worktree is cleared too.
    const plain = tempDir();
    writeIn(plain, "release/note.txt", "not a worktree");
    expect(buildRoot({ run, cwd, tmp: plain, live: release }).site).toBe(true);
  });

  test("a build that is not placed leaves no worktree behind, also when it fails", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run } = site();
    expect(buildRoot({ run, cwd, tmp, place: false }).site).toBe(true);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(git(cwd, "worktree", "list").split("\n")).toHaveLength(1);
    const noSetup: typeof sh = (cmd, args, opts) => {
      if (cmd === "mise" && args[1] === "setup") throw new Error("setup failed");
      return run(cmd, args, opts);
    };
    expect(() => buildRoot({ run: noSetup, cwd, tmp, place: false })).toThrow("setup failed");
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(git(cwd, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("the release's own Worker config replaces main's", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run: real, release } = site();
    writeIn(cwd, "apps/web/wrangler.jsonc", "main's");
    const run: typeof sh = (cmd, args, opts) => {
      const out = real(cmd, args, opts);
      if (args[0] === "worktree") writeIn(args[3] as string, "apps/web/wrangler.jsonc", "v1's");
      return out;
    };
    buildRoot({ run, cwd, tmp, live: release });
    expect(readIn(cwd, "apps/web/wrangler.jsonc")).toBe("v1's");
  });

  test("a checkout with no release tag stops the deploy, saying how to fetch it", () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    git(cwd, "tag", "-d", "v1.0.0");
    git(cwd, "tag", "v1.0.0-rc.1", release);
    expect(() => buildRoot({ run, cwd, tmp, live: release })).toThrow(
      "The checkout has no release tag: fetch it with its tags (fetch-depth: 0)",
    );
    expect(built).toEqual([]);
  });

  test("a setup that fails stops the deploy", () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    const broken: typeof sh = (cmd, args, opts) => {
      if (args[1] === "setup") throw new Error("offline");
      return run(cmd, args, opts);
    };
    expect(() => buildRoot({ run: broken, cwd, tmp, live: release })).toThrow("offline");
  });

  test("with nothing known to be live, a paused deploy and one off main stop", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built } = site();
    expect(() => buildRoot({ run, cwd, tmp, paused: true })).toThrow(
      "What is live can't be told, and content deploys are paused (CONTENT_DEPLOYS)",
    );
    writeIn(cwd, TALK, "title: Off main\n");
    const off = commitAll(cwd, "content: off main");
    expect(() => buildRoot({ run, cwd, tmp })).toThrow(
      `What is live can't be told, and ${off.slice(0, 7)} is not on main: the run's own content may not go live`,
    );
    expect(built).toEqual([]);
    // A pull request's try places nothing, so it may build its own content.
    expect(buildRoot({ run, cwd, tmp, place: false }).site).toBe(true);
  });

  test("a build that is not placed is fresh only when it holds the run's own content", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, release } = site();
    expect(buildRoot({ run, cwd, tmp, place: false })).toMatchObject({ site: true, fresh: true });
    expect(
      buildRoot({ run, cwd, tmp: tempDir(), live: release, paused: true, place: false }),
    ).toMatchObject({ site: true, fresh: false, content: release });
  });
});

describe("buildRoot with main's content", { tags: ["sanity"] }, () => {
  test("builds the release's code with the run's content, and lists the pages it changed", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release, head } = site();
    const root = buildRoot({ run, cwd, tmp, live: release });
    expect(built).toEqual(["export const code = 1; Second"]);
    expect(root).toEqual({
      root: "v1.0.0",
      site: true,
      fresh: true,
      content: head,
      pages: [{ path: "/speaking/genai/", title: "Second" }],
    });
    expect(readIn(cwd, "apps/web/dist/speaking/genai/index.html")).toBe("<title>Second</title>");
    expect(readIn(join(tmp, "release"), PHOTO)).toBe("jpeg");
  });

  test("a content merge older than, or the same as, what is live builds nothing", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release, head } = site();
    git(cwd, "checkout", "-q", release);
    expect(buildRoot({ run, cwd, tmp, live: head, contentOnly: true })).toEqual({
      root: "v1.0.0",
      site: false,
      fresh: false,
      pages: [],
    });
    git(cwd, "checkout", "-q", head);
    expect(buildRoot({ run, cwd, tmp, live: head, contentOnly: true }).site).toBe(false);
    expect(buildRoot({ run, cwd, tmp, contentOnly: true, paused: true }).site).toBe(false);
    expect(built).toEqual([]);
  });

  test("a release's deploy never takes content back: newer live content is kept", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release, head } = site();
    git(cwd, "checkout", "-q", release);
    expect(buildRoot({ run, cwd, tmp, live: head }).content).toBe(head);
    expect(built).toEqual(["export const code = 1; Second"]);
  });

  test("a paused deploy, and one off main, keep the live content", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, release, head } = site();
    expect(buildRoot({ run, cwd, tmp: tempDir(), live: release, paused: true }).content).toBe(
      release,
    );
    git(cwd, "checkout", "-q", "-b", "release/v1.0", release);
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    commitAll(cwd, "fix: on the branch");
    expect(buildRoot({ run, cwd, tmp, live: head }).content).toBe(head);
  });

  test("held facts in the content wait, and say which", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: ⟦Second⟧\n");
    const head = commitAll(cwd, "content: a guess");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    const root = buildRoot({ run, cwd, tmp, live: release, contentOnly: true });
    expect(root).toEqual({
      root: "v1.0.0",
      site: false,
      fresh: false,
      content: head,
      waiting: {
        reason: "held",
        tag: "v1.0.0",
        commit: head,
        marks: [`${TALK}:1: ⟦Second⟧`],
        files: [TALK],
      },
      pages: [],
    });
    expect(built).toEqual([]);
    expect(existsSync(join(cwd, "apps/web/dist"))).toBe(false);
  });

  test("a release whose content waits puts its code live with the live content", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: ⟦Second⟧\n");
    const head = commitAll(cwd, "content: a guess");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    const root = buildRoot({ run, cwd, tmp, live: release });
    expect(root).toMatchObject({
      root: "v1.0.0",
      site: true,
      content: release,
      waiting: { reason: "held", commit: head },
      pages: [],
    });
    expect(built).toEqual(["export const code = 1; First"]);
    expect(readIn(cwd, "apps/web/dist/speaking/genai/index.html")).toBe("<title>First</title>");
  });

  test("a release whose code can't build the live content either fails, rather than waiting", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built } = site();
    // The live content needs new code too, so the release's code can't build it.
    git(cwd, "checkout", "-q", "-b", "live", "v1.0.0");
    writeIn(cwd, TALK, "title: Live\nneeds: new code\n");
    const live = commitAll(cwd, "content: live");
    git(cwd, "checkout", "-q", "-");
    git(cwd, "merge", "-q", "-s", "ours", "--no-edit", live);
    writeIn(cwd, TALK, "title: [confirm it]\n");
    const head = commitAll(cwd, "content: held");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    let thrown: unknown;
    try {
      buildRoot({ run, cwd, tmp, live });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(
      `v1.0.0's code can't go live: ${head.slice(0, 7)}'s content waits (1 held fact in content), and the live ${live.slice(0, 7)}'s content doesn't build with v1.0.0's code`,
    );
    expect((thrown as Error).cause).toBeInstanceOf(Error);
    expect(built).toEqual([]);
    expect(existsSync(join(cwd, "apps/web/dist"))).toBe(false);
    // A content merge's own deploy still only waits: its held facts are the content's to fix.
    expect(buildRoot({ run, cwd, tmp: tempDir(), live, contentOnly: true })).toMatchObject({
      site: false,
      content: head,
      waiting: { reason: "held" },
    });
  });

  test("a release whose live content is held by its own check fails too", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built } = site();
    git(cwd, "checkout", "-q", "-b", "live", "v1.0.0");
    writeIn(cwd, TALK, "title: ⟦Live⟧\n");
    const live = commitAll(cwd, "content: live, held");
    git(cwd, "checkout", "-q", "-");
    git(cwd, "merge", "-q", "-s", "ours", "--no-edit", live);
    writeIn(cwd, TALK, "title: [confirm it]\n");
    const head = commitAll(cwd, "content: held");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    expect(() => buildRoot({ run, cwd, tmp, live })).toThrow(
      `and the live ${live.slice(0, 7)}'s content has 1 held fact by v1.0.0's check`,
    );
    expect(built).toEqual([]);
  });

  test("content the released code can't build waits, when the live content builds", () => {
    const printed = captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: Second\nneeds: new code\n");
    const head = commitAll(cwd, "content: a new field");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    expect(buildRoot({ run, cwd, tmp, live: release, contentOnly: true })).toMatchObject({
      site: false,
      content: head,
      waiting: { reason: "build", files: [TALK] },
    });
    expect(printed.log.join("\n")).toContain("doesn't build with v1.0.0's code");
    expect(built).toEqual(["export const code = 1; First"]);
    expect(buildRoot({ run, cwd, tmp: tempDir(), live: release })).toMatchObject({
      site: true,
      content: release,
      waiting: { reason: "build", commit: head },
    });
  });

  test("the live content's build starts clean, with nothing the failed build left", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run, release } = site();
    writeIn(cwd, TALK, "title: Second\nneeds: new code\n");
    const head = commitAll(cwd, "content: a new field");
    git(cwd, "update-ref", "refs/remotes/origin/main", head);
    const leftovers = [
      "apps/web/.astro/data-store.json",
      "apps/web/node_modules/.astro/x.json",
      "apps/web/dist/stale.html",
    ];
    const found: string[][] = [];
    const messy: typeof sh = (cmd, args, opts) => {
      if (cmd === "mise" && args[1] === "build") {
        found.push(leftovers.filter((file) => existsSync(join(opts.cwd, file))));
        for (const file of leftovers) writeIn(opts.cwd, file, "{}");
      }
      return run(cmd, args, opts);
    };
    expect(buildRoot({ run: messy, cwd, tmp, live: release })).toMatchObject({
      site: true,
      content: release,
    });
    expect(found).toEqual([[], []]);
  });

  test("a build that fails with the live content too, or with none to try, throws", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, release } = site();
    expect(() =>
      buildRoot({ run: brokenTools, cwd, tmp, live: release, contentOnly: true }),
    ).toThrow(/neither .* nor the live .* builds with v1\.0\.0's code/);
    expect(() => buildRoot({ run: brokenTools, cwd, tmp: tempDir() })).toThrow(
      /no other live content to tell why/,
    );
    expect(() =>
      buildRoot({ run: brokenTools, cwd, tmp: tempDir(), live: release, paused: true }),
    ).toThrow(/no other live content/);
  });

  test("tryContent says whether a pull request's content goes live on merge", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, tmp, run } = site();
    expect(tryContent({ run, cwd, tmp })).toEqual({
      live: true,
      why: "goes live on merge with v1.0.0's code",
    });
    expect(existsSync(join(cwd, "apps/web/dist"))).toBe(false);
    writeIn(cwd, TALK, "needs: new code\n");
    commitAll(cwd, "content: x");
    expect(tryContent({ run, cwd, tmp: tempDir() })).toEqual({
      live: false,
      why: "waits for a release, or the build itself is broken: it doesn't build with v1.0.0's code (the run's log has the error)",
    });
    writeIn(cwd, TALK, "title: [confirm the year]\n");
    commitAll(cwd, "content: y");
    expect(tryContent({ run, cwd, tmp: tempDir() })).toEqual({
      live: false,
      why: "waits: 1 held fact in content",
    });
  });
});

describe("what is live, and what changed", { tags: ["sanity"] }, () => {
  test("a content merge deploys when its content differs from what is live and isn't older", () => {
    const { cwd, release, head } = site();
    expect(contentChange({ cwd, live: release })).toEqual({ deploy: true, files: [TALK] });
    expect(contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 9;\n");
    commitAll(cwd, "feat: code only");
    expect(contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
    expect(contentChange({ cwd })).toEqual({ deploy: false, files: [] });
    git(cwd, "checkout", "-q", release);
    expect(contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
  });

  test("with nothing live known, the commit's own content change decides", () => {
    const { cwd, release } = site();
    expect(changedContent(sh, cwd, undefined, git(cwd, "rev-parse", "HEAD"))).toEqual([TALK]);
    expect(changedContent(sh, cwd, "not-a-commit", release)).toEqual([]);
  });

  test("overlayContent puts a commit's content in place of the release's, and drops the rest", () => {
    const { cwd, head } = site();
    const into = join(tempDir(), "release");
    writeIn(into, "apps/web/src/content/old.yaml", "gone\n");
    writeIn(into, "apps/web/src/lib/code.ts", "kept\n");
    overlayContent(sh, cwd, into, head);
    expect(readIn(into, TALK)).toBe("title: Second\n");
    expect(readIn(into, PHOTO)).toBe("jpeg");
    expect(existsSync(join(into, "apps/web/src/content/old.yaml"))).toBe(false);
    expect(readIn(into, "apps/web/src/lib/code.ts")).toBe("kept\n");
    git(cwd, "rm", "-rq", "apps/web/src");
    const bare = commitAll(cwd, "content: nothing");
    overlayContent(sh, cwd, into, bare);
    expect(existsSync(join(into, "apps/web/src/content"))).toBe(false);
  });

  test("changedPages finds each page named after a changed file or its page folder", () => {
    const dist = tempDir({
      "index.html": "<title>Home</title>",
      "studio/antarctica/index.html": "<title>Antarctica | Mark</title>",
      "blog/a-post/index.html": "<title>A post</title>",
      "blog/other/index.html": "<title>Other</title>",
      "lab/recipes/chili/index.html": "<title>Chili</title>",
      "lab/projects/bench/index.html": "<title>Bench</title>",
      "workshop/index.html": "<title>Workshop</title>",
    });
    expect(
      changedPages(
        dist,
        [
          "apps/web/src/content/studio/albums/antarctica/media.yaml",
          "apps/web/src/content/blog/posts/2024-05-a-post/body.md",
          "apps/web/src/content/lab/recipes/chili/recipe.cook",
          "apps/web/src/content/lab/projects/bench/guide.cook",
          "apps/web/src/content/workshop.yaml",
          "apps/web/src/content/labels.yaml",
          "apps/web/src/content/gone.yaml",
        ],
        (file) => !file.endsWith("gone.yaml"),
      ),
    ).toEqual([
      { path: "/blog/a-post/", title: "A post" },
      { path: "/lab/projects/bench/", title: "Bench" },
      { path: "/lab/recipes/chili/", title: "Chili" },
      { path: "/studio/antarctica/", title: "Antarctica | Mark" },
      { path: "/workshop/", title: "Workshop" },
    ]);
    expect(changedPages(dist, [])).toEqual([]);
    expect(changedPages(join(dist, "missing"), ["a/b.yaml"])).toEqual([]);
    const many = tempDir(
      Object.fromEntries(
        Array.from({ length: MAX_PAGES + 5 }, (_, i) => [`p${i}/x/index.html`, "<p>"]),
      ),
    );
    const pages = changedPages(many, ["apps/web/src/content/x.yaml"]);
    expect(pages).toHaveLength(MAX_PAGES);
    expect(pages[0]?.title).toBe("");
  });
});

const API = "https://api.github.com/repos/o/r/deployments";
const sha = (c: string) => c.repeat(40);

/** A fake GitHub answering each URL (and method) given, and what it was asked. */
const fakeGithub = (answers: Record<string, unknown>) => {
  const asked: string[] = [];
  const get = (async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    asked.push(`${key} ${(init.headers as Record<string, string>)["authorization"]}`);
    if (!(key in answers)) return new Response(null, { status: 404 });
    return Response.json(answers[key]);
  }) as typeof fetch;
  return { get, asked };
};

/** A GitHub that answers every request with one status, and counts the requests. */
const answering = (status: number) => {
  let count = 0;
  const get = (async () => {
    count++;
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { get, asked: () => count };
};

describe("deployedShas", { tags: ["sanity"] }, () => {
  test("gives the content the newest deploy with a live note put live, skipping the rest", async () => {
    const { get, asked } = fakeGithub({
      [`GET ${API}?environment=cloudflare-production&per_page=100`]: [
        { id: 4, sha: sha("d") },
        { id: 3, sha: sha("c") },
        { id: 2, sha: sha("b") },
        { id: 1, sha: sha("a") },
      ],
      // A deploy whose content waited: green, with no note.
      [`GET ${API}/4/statuses?per_page=100`]: [{ state: "success" }, { state: "in_progress" }],
      [`GET ${API}/3/statuses?per_page=100`]: [
        { state: "success", description: "" },
        { state: "in_progress", description: liveNote(sha("1")) },
      ],
      [`GET ${API}/2/statuses?per_page=100`]: [{ description: liveNote(sha("2")) }],
    });
    expect(await deployedShas({ get, token: "t", repo: "o/r" })).toEqual([sha("1")]);
    expect(asked).toHaveLength(3);
    expect(asked[0]).toBe(`GET ${API}?environment=cloudflare-production&per_page=100 Bearer t`);
  });

  test("gives none when no deploy has a note, reading the newest MAX_DEPLOYS in one page", async () => {
    const list = `GET ${API}?environment=cloudflare-production&per_page=${MAX_DEPLOYS}`;
    const answers: Record<string, unknown> = {
      [list]: Array.from({ length: MAX_DEPLOYS }, (_, i) => ({ id: i, sha: sha("e") })),
    };
    for (let i = 0; i < MAX_DEPLOYS; i++)
      answers[`GET ${API}/${i}/statuses?per_page=100`] = [{ description: "Deployed" }];
    const { get, asked } = fakeGithub(answers);
    expect(await deployedShas({ get, token: "t", repo: "o/r" })).toEqual([]);
    expect(asked.filter((a) => a.startsWith(list))).toHaveLength(1);
    const short = fakeGithub({ [list]: [] });
    expect(await deployedShas({ get: short.get, token: "t", repo: "o/r" })).toEqual([]);
  });

  test("tries each read again, and throws when the history still can't be read", async () => {
    const list = `GET ${API}?environment=cloudflare-production&per_page=100`;
    let fails = 2;
    const { get: answer } = fakeGithub({
      [list]: [{ id: 1, sha: sha("a") }],
      [`GET ${API}/1/statuses?per_page=100`]: [{ description: liveNote(sha("1")) }],
    });
    const flaky = (async (url: string, init?: RequestInit) =>
      fails-- > 0 ? new Response(null, { status: 502 }) : answer(url, init)) as typeof fetch;
    expect(await deployedShas({ get: flaky, token: "t", repo: "o/r", wait: 0 })).toEqual([
      sha("1"),
    ]);
    const down = answering(502);
    await expect(deployedShas({ get: down.get, token: "t", repo: "o/r", wait: 0 })).rejects.toThrow(
      /Can't read production's deploys: .*answered 502/,
    );
    expect(down.asked()).toBe(5);
  });

  test("an answer that another try can't change is asked for once", async () => {
    const { get, asked } = fakeGithub({});
    await expect(deployedShas({ get, token: "t", repo: "o/r", wait: 0 })).rejects.toThrow(
      /Can't read production's deploys: .*answered 404/,
    );
    expect(asked).toHaveLength(1);
    const denied = answering(401);
    await expect(
      deployedShas({ get: denied.get, token: "t", repo: "o/r", wait: 0 }),
    ).rejects.toThrow(/answered 401/);
    expect(denied.asked()).toBe(1);
  });

  test("reads past a note that `keep` refuses, to the one it keeps", async () => {
    const { get } = fakeGithub({
      [`GET ${API}?environment=cloudflare-production&per_page=100`]: [
        { id: 3, sha: sha("c") },
        { id: 2, sha: sha("b") },
        { id: 1, sha: sha("a") },
      ],
      [`GET ${API}/3/statuses?per_page=100`]: [{ description: liveNote(sha("9")) }],
      [`GET ${API}/2/statuses?per_page=100`]: [{ description: liveNote(sha("2")) }],
      [`GET ${API}/1/statuses?per_page=100`]: [{ description: liveNote(sha("1")) }],
    });
    const keep = (commit: string) => commit !== sha("9");
    expect(await deployedShas({ get, token: "t", repo: "o/r", keep })).toEqual([
      sha("9"),
      sha("2"),
    ]);
    expect(await deployedShas({ get, token: "t", repo: "o/r", keep: () => false })).toEqual([
      sha("9"),
      sha("2"),
      sha("1"),
    ]);
  });

  test("a note is read back only in its own form", () => {
    expect(notedContent(liveNote(sha("a")))).toBe(sha("a"));
    expect(notedContent(`${liveNote(sha("a"))} more`)).toBeUndefined();
    expect(notedContent("Live content abc")).toBeUndefined();
    expect(notedContent(undefined)).toBeUndefined();
  });

  test("the Site manager reads the note in the form it is written", () => {
    const read = ["tools/manage/src/catalog/upkeep.ts", "tools/manage/src/site/publish.ts"].map(
      (file) => {
        const form = /\/(\^Live content [^/]+\$)\//.exec(readFileSync(resolve(file), "utf8"))?.[1];
        return form ? new RegExp(form).exec(liveNote(sha("a")))?.[1] : `${file} reads no note`;
      },
    );
    expect(read).toEqual([sha("a"), sha("a")]);
  });
});

describe("noteLive", { tags: ["sanity"] }, () => {
  const find = `GET ${API}?environment=cloudflare-production&sha=${sha("f")}&per_page=1`;
  const options = { token: "t", repo: "o/r", sha: sha("f"), runUrl: "https://run", wait: 0 };

  test("notes the content on the run's own deployment", async () => {
    const posted: unknown[] = [];
    const { get, asked } = fakeGithub({ [find]: [{ id: 9 }], [`POST ${API}/9/statuses`]: {} });
    const spy = (async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") posted.push(JSON.parse(String(init.body)));
      return get(url, init);
    }) as typeof fetch;
    expect(await noteLive(sha("1"), { ...options, get: spy })).toBe("");
    expect(posted).toEqual([
      { state: "in_progress", description: liveNote(sha("1")), log_url: "https://run" },
    ]);
    expect(asked).toEqual([`${find} Bearer t`, `POST ${API}/9/statuses Bearer t`]);
  });

  test("sends its note as JSON", async () => {
    const sent: Record<string, string>[] = [];
    const { get } = fakeGithub({ [find]: [{ id: 9 }], [`POST ${API}/9/statuses`]: {} });
    const spy = (async (url: string, init: RequestInit = {}) => {
      sent.push(init.headers as Record<string, string>);
      return get(url, init);
    }) as typeof fetch;
    expect(await noteLive(sha("1"), { ...options, get: spy })).toBe("");
    expect(sent[0]).not.toHaveProperty("content-type");
    expect(sent[1]).toMatchObject({
      accept: "application/vnd.github+json",
      authorization: "Bearer t",
      "content-type": "application/json",
    });
  });

  test("tries again, and says what went wrong at the last try", async () => {
    const none = fakeGithub({ [find]: [] });
    expect(await noteLive(sha("1"), { ...options, get: none.get })).toContain(
      `production has no deployment for ${sha("f")}`,
    );
    expect(none.asked).toHaveLength(5);
    const refused = fakeGithub({ [find]: [{ id: 9 }] });
    expect(await noteLive(sha("1"), { ...options, get: refused.get })).toContain("answered 404");
  });
});

/**
 * Production's deploys in a row, as workers.yml runs them: each reads what is live from the notes,
 * builds, and notes its content when the site deployed.
 */
const onMain = (cwd: string, commit: string) =>
  spawnSync("git", ["merge-base", "--is-ancestor", commit, "origin/main"], { cwd }).status === 0;

const inARow =
  (cwd: string, run: typeof sh, notes: string[]) =>
  (options: Parameters<typeof buildRoot>[0] = {}) => {
    const live = notes.find((commit) => onMain(cwd, commit));
    const root = buildRoot({ run, cwd, tmp: tempDir(), ...(live && { live }), ...options });
    if (root.site && root.content) notes.unshift(root.content);
    return root;
  };

describe("what is live, deploy after deploy", { tags: ["sanity"] }, () => {
  test("paused deploys in a row keep the live content", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, run, built, release } = site();
    const deploy = inARow(cwd, run, [release]);
    expect(deploy({ paused: true }).content).toBe(release);
    expect(deploy({ paused: true }).content).toBe(release);
    expect(deploy({ paused: true, contentOnly: true }).site).toBe(false);
    expect(built).toEqual(["export const code = 1; First", "export const code = 1; First"]);
    expect(deploy().content).not.toBe(release);
    expect(built.at(-1)).toBe("export const code = 1; Second");
  });

  test("content that waited is tried again by a rerun", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, run, built, release, head } = site();
    let flaky = true;
    const once: typeof sh = (cmd, args, opts) => {
      if (
        flaky &&
        cmd === "mise" &&
        args[1] === "build" &&
        readIn(opts.cwd, TALK).includes("Second")
      ) {
        flaky = false;
        throw new Error("the network dropped");
      }
      return run(cmd, args, opts);
    };
    const notes = [release];
    const deploy = inARow(cwd, once, notes);
    expect(deploy({ contentOnly: true })).toMatchObject({
      site: false,
      waiting: { reason: "build" },
    });
    expect(notes).toEqual([release]);
    expect(deploy({ contentOnly: true })).toMatchObject({ site: true, content: head });
    expect(notes).toEqual([head, release]);
    expect(built.at(-1)).toBe("export const code = 1; Second");
  });

  test("a release-branch deploy keeps the live content, and the Sunday after puts main's live", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { cwd, run, built, release, head } = site();
    const notes = [release];
    const deploy = inARow(cwd, run, notes);
    git(cwd, "checkout", "-q", "-b", "release/v1.0", release);
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    commitAll(cwd, "fix: on the branch");
    expect(deploy().content).toBe(release);
    git(cwd, "checkout", "-q", head);
    expect(deploy().content).toBe(head);
    expect(notes).toEqual([head, release, release]);
    expect(built).toEqual(["export const code = 1; First", "export const code = 1; Second"]);
  });
});

/** A fake github-script API with the open issues given, and what it was asked to do. */
const issues = (open: { number: number; title: string; pull_request?: object }[]) => {
  const did: string[] = [];
  const asked: Record<string, unknown>[] = [];
  const api = {
    github: {
      paginate: async (_: unknown, args: Record<string, unknown>) => {
        asked.push(args);
        return open;
      },
      rest: {
        issues: {
          listForRepo: () => undefined,
          create: async (a: { title: string; body: string }) =>
            void did.push(`create ${a.title}\n${a.body}`),
          update: async (a: {
            issue_number: number;
            body?: string;
            state?: string;
            state_reason?: string;
          }) =>
            void did.push(
              `update #${a.issue_number} ${a.state ? `${a.state} as ${a.state_reason}` : a.body}`,
            ),
          createComment: async (a: { issue_number: number; body: string }) =>
            void did.push(`comment #${a.issue_number} ${a.body}`),
        },
      },
    },
    context: { repo: { owner: "o", repo: "r" }, serverUrl: "https://github.com", runId: 7 },
  };
  return { api, did, asked };
};

describe("the waiting notice", { tags: ["sanity"] }, () => {
  const held = {
    reason: "held" as const,
    tag: "v1.0.0",
    commit: "abcdef1234",
    marks: [`${TALK}:1: ⟦x⟧`],
    files: [TALK],
  };
  test("content that waits opens the issue, then rewrites it", async () => {
    const first = issues([
      { number: 4, title: "Other" },
      { number: 5, title: WAITING_TITLE, pull_request: {} },
    ]);
    expect(await notice(first.api, { waiting: held, deployed: false })).toBe("opened");
    expect(first.did[0]).toContain(`create ${WAITING_TITLE}\nThe content on \`main\` at abcdef1`);
    const again = issues([{ number: 6, title: WAITING_TITLE }]);
    expect(await notice(again.api, { waiting: held, deployed: false })).toBe("updated");
    expect(again.did[0]).toMatch(/^update #6 The content on/);
  });

  test("a deploy that put content live closes it; anything else leaves it", async () => {
    const live = issues([{ number: 6, title: WAITING_TITLE }]);
    expect(await notice(live.api, { deployed: true })).toBe("closed");
    expect(live.did).toEqual([
      "comment #6 The content is live: [this deploy](https://github.com/o/r/actions/runs/7) put it on markurtz.com.",
      "update #6 closed as completed",
    ]);
    // Only open issues are read, and each of them: the notice is found by its title.
    expect(live.asked).toEqual([expect.objectContaining({ owner: "o", repo: "r", state: "open" })]);
    expect(
      await notice(issues([{ number: 6, title: WAITING_TITLE }]).api, { deployed: false }),
    ).toBe("none");
    expect(await notice(issues([]).api, { deployed: true })).toBe("none");
  });

  test("the body names the marks or the release, and the files", () => {
    expect(waitingBody(held, "u")).toContain(`- \`${TALK}:1: ⟦x⟧\``);
    const build = waitingBody(
      { reason: "build", tag: "v1.0.0", commit: "abc", files: [] },
      "https://run",
    );
    expect(build).toContain("It doesn't build with v1.0.0's code");
    expect(build).toContain("[The deploy's run](https://run)");
    expect(build).toContain("- (no files differ from what is live)");
  });
});

/** A fake fetch answering each URL with the statuses given, in turn (the last one repeats). */
const fakeFetch = (answers: Record<string, number[]>) => {
  const asked: string[] = [];
  const get = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const key = `${init?.method ?? "GET"} ${String(url)}`;
    const sent = (init?.headers as Record<string, string> | undefined)?.["authorization"];
    asked.push(sent ? `${key} as ${sent}` : key);
    const list = answers[key] ?? [];
    if (!list.length) throw new Error("offline");
    const status = list.length > 1 ? (list.shift() as number) : (list[0] as number);
    return new Response(null, { status });
  };
  return { get: get as typeof fetch, asked };
};
const ORIGIN = "https://dev.markurtz.com";

describe("checkLive", { tags: ["sanity"] }, () => {
  test("passes when the home page, the client page and the Worker's refusal answer", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/`]: [200],
      [`GET ${ORIGIN}${CLIENT_PAGE}`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0 })).toEqual([]);
    expect(asked).toEqual([
      `GET ${ORIGIN}/`,
      `GET ${ORIGIN}${CLIENT_PAGE}`,
      // A link no client holds, so the Worker refuses it.
      `POST ${ORIGIN}/clients/api/session as Bearer not-a-real-link`,
    ]);
  });

  test("asks for the client page under Studio, where the site has it", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/studio/clients/`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { client: true }, { get, wait: 0 })).toEqual([]);
    expect(asked[0]).toBe(`GET ${ORIGIN}/studio/clients/`);
  });

  test("tries again while a page is still on its way", async () => {
    const { get, asked } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 503, 200] });
    expect(await checkLive(ORIGIN, { site: true }, { get, wait: 0 })).toEqual([]);
    expect(asked).toHaveLength(3);
  });

  test("names each part that doesn't answer as it should, after five tries", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}${CLIENT_PAGE}`]: [404],
      [`POST ${ORIGIN}/clients/api/session`]: [200],
    });
    expect(await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/ answered 0, not 200`,
      `${ORIGIN}${CLIENT_PAGE} answered 404, not 200`,
      "the client Worker answered a made-up link with 200, not 403",
    ]);
    expect(asked).toHaveLength(15);
  });

  test("each changed page answers 200 and shows its title, after tries", async () => {
    const asked: string[] = [];
    const answers: Record<string, Response[]> = {
      [`${ORIGIN}/a/`]: [new Response("<title>A</title>")],
      [`${ORIGIN}/b/`]: [new Response("<title>Old</title>")],
      [`${ORIGIN}/c/`]: [new Response(null, { status: 404 })],
    };
    const get = (async (url: string) => {
      asked.push(String(url));
      if (String(url) === `${ORIGIN}/`) return new Response(null, { status: 200 });
      const answer = answers[String(url)]?.[0];
      if (!answer) throw new Error("offline");
      return answer.clone();
    }) as typeof fetch;
    const pages = [
      { path: "/a/", title: "A" },
      { path: "/b/", title: "B" },
      { path: "/c/", title: "C" },
      { path: "/d/", title: "D" },
    ];
    expect(await checkLive(ORIGIN, { site: true, pages }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/b/ doesn't show its title, B`,
      `${ORIGIN}/c/ answered 404, not 200`,
      `${ORIGIN}/d/ answered 0, not 200`,
    ]);
    expect(asked.filter((u) => u.endsWith("/a/"))).toHaveLength(1);
    expect(asked.filter((u) => u.endsWith("/b/"))).toHaveLength(5);
    expect(await checkLive(ORIGIN, { pages }, { get, wait: 0 })).toEqual([]);
  });

  test("a changed page built with no title only has to answer", async () => {
    // No title element at all: a check that looked for an empty one would fail it.
    const get = (async (url: string) =>
      new Response("<html><body>A page</body></html>", {
        status: String(url).endsWith("/gone/") ? 404 : 200,
      })) as typeof fetch;
    const pages = [
      { path: "/untitled/", title: "" },
      { path: "/gone/", title: "" },
    ];
    expect(await checkLive(ORIGIN, { site: true, pages }, { get, wait: 0 })).toEqual([
      `${ORIGIN}/gone/ answered 404, not 200`,
    ]);
  });

  test("checks nothing when nothing was deployed", async () => {
    const { get, asked } = fakeFetch({});
    expect(await checkLive(ORIGIN, {}, { get, wait: 0 })).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("waits between tries by default", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { get } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 200] });
    const done = checkLive(ORIGIN, { site: true }, { get });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await done).toEqual([]);
  });
});

describe("sh", { tags: ["sanity"] }, () => {
  test("returns a command's output when captured, and streams it otherwise", () => {
    const cwd = tempDir();
    expect(
      sh(process.execPath, ["-e", "process.stdout.write(process.cwd())"], { cwd, capture: true }),
    ).toBe(realpathSync(cwd));
    expect(sh(process.execPath, ["-e", ""], { cwd })).toBe("");
  });
});

describe("buildRoot's defaults", { tags: ["sanity"] }, () => {
  test("builds in the working folder, with the release worktree under RUNNER_TEMP", () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    inDir(cwd);
    withEnv({ RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: undefined });
    buildRoot({ run, live: release });
    expect(built).toEqual(["export const code = 1; Second"]);
    expect(existsSync(join(tmp, "release", TALK))).toBe(true);
    expect(existsSync(join(cwd, "apps/web/dist/index.html"))).toBe(true);
  });

  test("with no RUNNER_TEMP, the worktree goes in the system's temp folder, not the checkout", () => {
    captureConsole();
    const { cwd, run, release } = site();
    withEnv({ RUNNER_TEMP: "", TMPDIR: tempDir(), GITHUB_STEP_SUMMARY: undefined });
    buildRoot({ run, cwd, live: release });
    expect(existsSync(join(process.env["TMPDIR"] as string, "release", TALK))).toBe(true);
  });
});

describe("moveFolder", { tags: ["sanity"] }, () => {
  test("replaces a build already there", () => {
    const dir = tempDir({ "from/index.html": "new", "to/stale.html": "old" });
    moveFolder(join(dir, "from"), join(dir, "to"));
    expect(readIn(dir, "to/index.html")).toBe("new");
    expect(existsSync(join(dir, "to/stale.html"))).toBe(false);
    expect(existsSync(join(dir, "from"))).toBe(false);
  });

  test("copies across file systems, where a rename can't", () => {
    const dir = tempDir({ "from/a/index.html": "new" });
    moveFolder(join(dir, "from"), join(dir, "deep/to"), failing("EXDEV"));
    expect(readIn(dir, "deep/to/a/index.html")).toBe("new");
    expect(existsSync(join(dir, "from"))).toBe(false);
  });

  test("any other failure stops the deploy", () => {
    const dir = tempDir({ "from/index.html": "new" });
    expect(() => moveFolder(join(dir, "from"), join(dir, "to"), failing("EACCES"))).toThrow(
      "EACCES",
    );
  });
});

/** Production's deploy history, with no notes. */
const noDeploys = async (): Promise<string[]> => [];

/** Production's deploy history, which GitHub doesn't answer. */
const unreadable = async (): Promise<string[]> => {
  throw new Error("Can't read production's deploys: 502");
};

describe("main", { tags: ["sanity"] }, () => {
  test("root builds the root and writes its outputs", async () => {
    captureConsole();
    const { cwd, tmp, run, head } = site();
    withEnv({
      GITHUB_OUTPUT: join(tmp, "out.txt"),
      GITHUB_STEP_SUMMARY: undefined,
      CONTENT_ONLY: "",
      CONTENT_DEPLOYS: "",
    });
    expect(await main(["root"], { run, cwd, tmp, deploys: noDeploys })).toBe(0);
    expect(existsSync(join(cwd, "apps/web/dist/index.html"))).toBe(true);
    expect(readIn(tmp, "out.txt")).toBe(
      `site=true\nfresh=true\ncontent=${head}\npages=[{"path":"/speaking/genai/","title":"Second"}]\nwaiting=\n`,
    );
  });

  test("root and changed stop, building nothing, when what is live can't be told", async () => {
    const printed = captureConsole();
    const { cwd, tmp, run, built } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), CONTENT_DEPLOYS: "off" });
    expect(await main(["root"], { run, cwd, tmp, deploys: unreadable })).toBe(1);
    expect(await main(["changed"], { run, cwd, deploys: unreadable })).toBe(1);
    expect(built).toEqual([]);
    expect(existsSync(join(tmp, "out.txt"))).toBe(false);
    expect(printed.error).toEqual([
      "::error::Can't read production's deploys: 502",
      "::error::Can't read production's deploys: 502",
    ]);
  });

  test("a note off main never counts as live: the newest note on main, or the release, does", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release, head } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), CONTENT_ONLY: "", CONTENT_DEPLOYS: "off" });
    git(cwd, "checkout", "-q", "-b", "release/1.0", release);
    writeIn(cwd, TALK, "title: Patched\n");
    const patch = commitAll(cwd, "content: a release branch's");
    git(cwd, "checkout", "-q", "-");
    const kept: string[][] = [];
    const deploys = async ({ keep }: { keep?: (sha: string) => boolean } = {}) => {
      kept.push([patch, release].filter((c) => keep?.(c)));
      return [patch];
    };
    // Paused: the site keeps what is live, the release's content, not the branch's or main's.
    expect(await main(["root"], { run, cwd, tmp, deploys })).toBe(0);
    expect(kept).toEqual([[release]]);
    expect(built).toEqual(["export const code = 1; First"]);
    expect(readIn(tmp, "out.txt")).toContain(`site=true\nfresh=false\ncontent=${release}\n`);
    withEnv({ CONTENT_DEPLOYS: "" });
    expect(await main(["root"], { run, cwd, tmp: tempDir(), deploys })).toBe(0);
    expect(readIn(tmp, "out.txt")).toContain(`site=true\nfresh=true\ncontent=${head}\n`);
  });

  test("root, changed and try read what is live and pass on what they found", async () => {
    captureConsole();
    const { cwd, tmp, run, release, head } = site();
    withEnv({
      GITHUB_OUTPUT: join(tmp, "out.txt"),
      GITHUB_STEP_SUMMARY: join(tmp, "s.md"),
      CONTENT_ONLY: "true",
      CONTENT_DEPLOYS: "",
    });
    const deploys = async () => [release];
    expect(await main(["changed"], { cwd, deploys })).toBe(0);
    expect(await main(["root"], { run, cwd, tmp, deploys })).toBe(0);
    expect(await main(["try"], { run, cwd, tmp: tempDir() })).toBe(0);
    const out = readIn(tmp, "out.txt");
    expect(out).toContain("deploy=true\n");
    expect(out).toContain(`content=${head}\n`);
    expect(out).toContain('pages=[{"path":"/speaking/genai/","title":"Second"}]\n');
    expect(out).toContain("live=true\nwhy=goes live on merge with v1.0.0's code\n");
    expect(readIn(tmp, "s.md")).toContain("- content deploy: 1 file");
    withEnv({ CONTENT_DEPLOYS: "off" });
    expect(await main(["root"], { run, cwd, tmp, deploys })).toBe(0);
    expect(readIn(tmp, "out.txt")).toContain("site=false\nfresh=false\ncontent=\n");
    expect(await main(["changed"], { cwd, deploys: async () => [head] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toMatch(/deploy=false\n$/);
  });

  test("what is live is the last note the history gives, when that one is on main", async () => {
    captureConsole();
    const { cwd, tmp, head } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), GITHUB_STEP_SUMMARY: undefined });
    // The history stops at the first note on main: the notes before it are off main.
    const asked: boolean[] = [];
    const deploys: typeof deployedShas = async ({ keep = () => true } = {}) => {
      asked.push(keep("0".repeat(40)), keep(head));
      return ["0".repeat(40), head];
    };
    expect(await main(["changed"], { cwd, deploys })).toBe(0);
    expect(asked).toEqual([false, true]);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\n");
    // With no note on main, the newest release's commit is what is live.
    git(cwd, "tag", "vnext");
    expect(await main(["changed"], { cwd, deploys: async () => ["0".repeat(40)] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\n");
  });

  test("before any deploy noted its content, the newest release's commit is live", async () => {
    captureConsole();
    const { cwd, tmp, release } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), GITHUB_STEP_SUMMARY: undefined });
    git(cwd, "checkout", "-q", release);
    expect(await main(["changed"], { cwd, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\n");
    git(cwd, "checkout", "-q", "-");
    expect(await main(["changed"], { cwd, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\n");
    const untagged = tempRepo({ [TALK]: "title: A\n" });
    git(untagged, "update-ref", "refs/remotes/origin/main", commitAll(untagged, "content: a"));
    expect(await main(["changed"], { cwd: untagged, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\ndeploy=false\n");
  });

  test("a checkout fetched without main stops root and changed, saying how to fetch it", async () => {
    const printed = captureConsole();
    const { cwd, tmp, run, built, release } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), GITHUB_STEP_SUMMARY: undefined });
    git(cwd, "update-ref", "-d", "refs/remotes/origin/main");
    expect(await main(["changed"], { cwd, deploys: async () => [release] })).toBe(1);
    expect(await main(["root"], { run, cwd, tmp, deploys: async () => [release] })).toBe(1);
    expect(() => buildRoot({ run, cwd, tmp, live: release })).toThrow("fetch-depth: 0");
    expect(built).toEqual([]);
    expect(existsSync(join(tmp, "out.txt"))).toBe(false);
    expect(printed.error[0]).toMatch(/^::error::.*origin\/main.*fetch-depth: 0/);
  });

  test("changed writes no outputs outside a run", async () => {
    captureConsole();
    const { cwd, release } = site();
    withEnv({ GITHUB_OUTPUT: undefined, GITHUB_STEP_SUMMARY: undefined });
    expect(await main(["changed"], { cwd, deploys: async () => [release] })).toBe(0);
  });

  test("note notes the content on the run's deployment, and fails when it can't", async () => {
    const printed = captureConsole();
    const find = `GET ${API}?environment=cloudflare-production&sha=${sha("f")}&per_page=1`;
    const { get } = fakeGithub({ [find]: [{ id: 9 }], [`POST ${API}/9/statuses`]: {} });
    const options = { get, token: "t", repo: "o/r", sha: sha("f"), wait: 0 };
    expect(await main(["note", sha("1")], options)).toBe(0);
    expect(printed.log.join("\n")).toContain("Noted 1111111's content as live");
    const none = fakeGithub({});
    expect(await main(["note", sha("1")], { ...options, get: none.get })).toBe(1);
    expect(printed.error[0]).toMatch(/^::error::Can't note the live content/);
    expect(await main(["note", "abc"], options)).toBe(2);
  });

  test("check asks for each changed page from PAGES", async () => {
    captureConsole();
    const { get, asked } = fakeFetch({ [`GET ${ORIGIN}/`]: [200], [`GET ${ORIGIN}/a/`]: [404] });
    withEnv({ PAGES: '[{"path":"/a/","title":"A"}]' });
    expect(await main(["check", ORIGIN, "--site"], { get, wait: 0 })).toBe(1);
    expect(asked).toContain(`GET ${ORIGIN}/a/`);
  });

  test("check passes when what was deployed answers, as the workflow passes its flags", async () => {
    const printed = captureConsole();
    const { get } = fakeFetch({ [`GET ${ORIGIN}/`]: [200] });
    const argv = ["check", `${ORIGIN}/`, "--site=true", "--client=false"];
    expect(await main(argv, { get, wait: 0 })).toBe(0);
    expect(printed.log.join("\n")).toContain("what was deployed answers");
  });

  test("check says so when nothing was deployed, instead of that it answers", async () => {
    const printed = captureConsole();
    const { get, asked } = fakeFetch({});
    expect(await main(["check", ORIGIN, "--site=false"], { get, wait: 0 })).toBe(0);
    expect(asked).toEqual([]);
    expect(printed.log.join("\n")).toContain("nothing was deployed, so nothing to check");
    expect(printed.log.join("\n")).not.toContain("answers");
  });

  test("check fails with an error line for each problem", async () => {
    const printed = captureConsole();
    const { get } = fakeFetch({ [`GET ${ORIGIN}${CLIENT_PAGE}`]: [500] });
    expect(await main(["check", ORIGIN, "--client"], { get, wait: 0 })).toBe(1);
    expect(printed.error[0]).toMatch(/^::error::.*clients\/ answered 500/);
  });

  test("anything else prints the usage", async () => {
    const printed = captureConsole();
    expect(await main([])).toBe(2);
    expect(await main(["check", "http://insecure.example"])).toBe(2);
    expect(printed.error.join("\n")).toContain("usage: node .github/scripts/deploy.mjs root");
  });

  test("runs its command line when node runs it as a script", async () => {
    const before = process.argv;
    process.argv = [process.execPath, resolve(".github/scripts/deploy.mjs")];
    onTestFinished(() => {
      process.argv = before;
      process.exitCode = undefined;
    });
    const printed = captureConsole();
    vi.resetModules();
    await import("../../../scripts/deploy.mjs");
    expect(process.exitCode).toBe(2);
    expect(printed.error).toHaveLength(1);
  });
});
