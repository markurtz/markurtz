// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The production site's build: the newest release's code with main's content, in its own worktree,
// placed in the checkout's own build folder; content that waits (held facts, or a build the
// released code can't make); what changed since what is live, and the changed pages.
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { commitAll, gitIn, inDir, readIn, tempDir, tempRepo, writeIn } from "@markurtz/testing/fs";
import {
  PHOTO,
  TALK,
  buildRoot,
  command,
  noted,
  sh,
  site,
  tryContent,
  type Deploy,
  type Run,
} from "../../helpers/deploy";

// No test writes a run's summary unless it names a file for one.
beforeEach(() => {
  vi.stubEnv("GITHUB_STEP_SUMMARY", undefined);
});

/** Makes the script's renames fail with this error code, for one test. */
const renames = vi.hoisted(() => ({ fail: "" }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const renameSync: typeof fs.renameSync = (from, to) => {
    if (renames.fail) throw Object.assign(new Error(renames.fail), { code: renames.fail });
    fs.renameSync(from, to);
  };
  return { ...fs, default: { ...fs, renameSync }, renameSync };
});
afterEach(() => {
  renames.fail = "";
  vi.unstubAllEnvs();
});

/** Runs `changed`, as main.yml does, and gives its answer and the files it printed. */
const contentChange = async ({ live, ...options }: Deploy) => {
  const printed = captureConsole();
  const { out } = await command(["changed"], { ...options, deploys: noted(live) });
  return { deploy: out["deploy"] === "true", files: printed.log.join("\n").split("\n").slice(1) };
};

/**
 * Leaves nothing known to be live: main becomes a commit that holds no release, so with no note
 * in the deploy history either, no commit on main is known to be on markurtz.com.
 */
const unknownLive = (cwd: string): void => {
  const empty = gitIn(cwd, "hash-object", "-t", "tree", "/dev/null");
  gitIn(cwd, "update-ref", "refs/remotes/origin/main", gitIn(cwd, "commit-tree", empty, "-m", "x"));
};

/** Runs commands, but every site build fails, as when the tools break. */
const brokenTools: Run = (cmd, args, opts) => {
  if (cmd === "mise" && args[1] === "build") throw new Error("the tools broke");
  return cmd === "mise" ? "" : sh(cmd, args, { ...opts, capture: opts.capture ?? false });
};

/** A runner that also records each command, with the last part of the folder it ran in. */
const recording = (run: Run) => {
  const calls: string[] = [];
  const recorded: Run = (cmd, args, opts) => {
    calls.push(`${opts.cwd.split("/").pop()}: ${cmd} ${args.join(" ")}`);
    return run(cmd, args, opts);
  };
  return { run: recorded, calls };
};

describe("the root build", { tags: ["sanity"] }, () => {
  test("builds the newest release in its own worktree, set up there, and says so", async () => {
    captureConsole();
    const { cwd, tmp, run: real, release, head } = site();
    withEnv({ GITHUB_STEP_SUMMARY: join(tmp, "summary.md") });
    // A pre-release is no release, and only a version is one: a tag such as vnext sorts first.
    for (const tag of ["v1.1.0-rc.1", "vnext", "v10", "v1.2", "v1.2.0.1"]) gitIn(cwd, "tag", tag);
    const { run, calls } = recording(real);
    expect((await buildRoot({ run, cwd, tmp, live: release })).site).toBe(true);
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

  test("a code-only merge queued as a content deploy builds nothing when its content is live", async () => {
    const printed = captureConsole();
    const { cwd, tmp, run, built, head } = site();
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    const code = commitAll(cwd, "feat: code only");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", code);
    expect((await buildRoot({ run, cwd, tmp, live: head, contentOnly: true })).site).toBe(false);
    expect(built).toEqual([]);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(printed.log).toEqual([
      `::notice::Nothing to deploy: ${code.slice(0, 7)} changes no content since the live ${head.slice(0, 7)}`,
    ]);
    // A release's deploy of the same commit still builds: its code goes live.
    expect((await buildRoot({ run, cwd, tmp, live: head })).site).toBe(true);
  });

  test("a release folder left in the scratch folder doesn't stop the next build", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    expect((await buildRoot({ run, cwd, tmp, live: release })).site).toBe(true);
    writeIn(tmp, "release/left-behind.txt", "from the first run");
    expect((await buildRoot({ run, cwd, tmp, live: release })).site).toBe(true);
    expect(built).toHaveLength(2);
    expect(existsSync(join(tmp, "release/left-behind.txt"))).toBe(false);
    // A folder that was never a worktree is cleared too.
    const plain = tempDir();
    writeIn(plain, "release/note.txt", "not a worktree");
    expect((await buildRoot({ run, cwd, tmp: plain, live: release })).site).toBe(true);
  });

  test("a pull request's try leaves no worktree behind, also when it fails", async () => {
    captureConsole();
    const { cwd, tmp, run } = site();
    expect((await tryContent({ run, cwd, tmp })).live).toBe(true);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(gitIn(cwd, "worktree", "list").split("\n")).toHaveLength(1);
    const noSetup: Run = (cmd, args, opts) => {
      if (cmd === "mise" && args[1] === "setup") throw new Error("setup failed");
      return run(cmd, args, opts);
    };
    await expect(tryContent({ run: noSetup, cwd, tmp })).rejects.toThrow("setup failed");
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(gitIn(cwd, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("the release's own Worker config replaces main's", async () => {
    captureConsole();
    const { cwd, tmp, run: real, release } = site();
    writeIn(cwd, "apps/web/wrangler.jsonc", "main's");
    const run: Run = (cmd, args, opts) => {
      const out = real(cmd, args, opts);
      if (args[0] === "worktree") writeIn(args[3] as string, "apps/web/wrangler.jsonc", "v1's");
      return out;
    };
    await buildRoot({ run, cwd, tmp, live: release });
    expect(readIn(cwd, "apps/web/wrangler.jsonc")).toBe("v1's");
  });

  test("a checkout with no release tag stops the deploy, saying how to fetch it", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    gitIn(cwd, "tag", "-d", "v1.0.0");
    for (const tag of ["v1.0.0-rc.1", "vnext", "validated"]) gitIn(cwd, "tag", tag, release);
    await expect(buildRoot({ run, cwd, tmp, live: release })).rejects.toThrow(
      "The checkout has no release tag: fetch it with its tags (fetch-depth: 0)",
    );
    expect(built).toEqual([]);
  });

  test("a setup that fails stops the deploy", async () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    const broken: Run = (cmd, args, opts) => {
      if (args[1] === "setup") throw new Error("offline");
      return run(cmd, args, opts);
    };
    await expect(buildRoot({ run: broken, cwd, tmp, live: release })).rejects.toThrow("offline");
  });

  test("with nothing known to be live, a paused deploy and one off main stop", async () => {
    captureConsole();
    const { cwd, tmp, run, built, head } = site();
    unknownLive(cwd);
    await expect(buildRoot({ run, cwd, tmp, paused: true })).rejects.toThrow(
      "What is live can't be told, and content deploys are paused (CONTENT_DEPLOYS)",
    );
    await expect(buildRoot({ run, cwd, tmp })).rejects.toThrow(
      `What is live can't be told, and ${head.slice(0, 7)} is not on main: the run's own content may not go live`,
    );
    expect(built).toEqual([]);
    // A pull request's try places nothing, so it may build its own content.
    expect((await tryContent({ run, cwd, tmp })).live).toBe(true);
  });
});

describe("the root build with main's content", { tags: ["sanity"] }, () => {
  test("builds the release's code with the run's content, and lists the pages it changed", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release, head } = site();
    const root = await buildRoot({ run, cwd, tmp, live: release });
    expect(built).toEqual(["export const code = 1; Second"]);
    expect(root).toEqual({
      site: true,
      fresh: true,
      content: head,
      pages: [{ path: "/speaking/genai/", title: "Second" }],
    });
    expect(readIn(cwd, "apps/web/dist/speaking/genai/index.html")).toBe("<title>Second</title>");
    expect(readIn(join(tmp, "release"), PHOTO)).toBe("jpeg");
  });

  test("a content merge older than, or the same as, what is live builds nothing", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release, head } = site();
    gitIn(cwd, "checkout", "-q", release);
    expect(await buildRoot({ run, cwd, tmp, live: head, contentOnly: true })).toEqual({
      site: false,
      fresh: false,
      pages: [],
    });
    gitIn(cwd, "checkout", "-q", head);
    expect((await buildRoot({ run, cwd, tmp, live: head, contentOnly: true })).site).toBe(false);
    expect((await buildRoot({ run, cwd, tmp, contentOnly: true, paused: true })).site).toBe(false);
    expect(built).toEqual([]);
  });

  test("a release's deploy never takes content back: newer live content is kept", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release, head } = site();
    gitIn(cwd, "checkout", "-q", release);
    expect((await buildRoot({ run, cwd, tmp, live: head })).content).toBe(head);
    expect(built).toEqual(["export const code = 1; Second"]);
  });

  test("a paused deploy, and one off main, keep the live content", async () => {
    captureConsole();
    const { cwd, tmp, run, release, head } = site();
    expect(
      (await buildRoot({ run, cwd, tmp: tempDir(), live: release, paused: true })).content,
    ).toBe(release);
    gitIn(cwd, "checkout", "-q", "-b", "release/v1.0", release);
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 3;\n");
    commitAll(cwd, "fix: on the branch");
    expect((await buildRoot({ run, cwd, tmp, live: head })).content).toBe(head);
  });

  test("held facts in the content wait, and say which", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: ⟦Second⟧\n");
    const head = commitAll(cwd, "content: a guess");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    const root = await buildRoot({ run, cwd, tmp, live: release, contentOnly: true });
    expect(root).toEqual({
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

  test("a release whose content waits puts its code live with the live content", async () => {
    captureConsole();
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: ⟦Second⟧\n");
    const head = commitAll(cwd, "content: a guess");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    const root = await buildRoot({ run, cwd, tmp, live: release });
    expect(root).toMatchObject({
      site: true,
      content: release,
      waiting: { reason: "held", commit: head },
      pages: [],
    });
    expect(built).toEqual(["export const code = 1; First"]);
    expect(readIn(cwd, "apps/web/dist/speaking/genai/index.html")).toBe("<title>First</title>");
  });

  test("a release whose code can't build the live content either fails, rather than waiting", async () => {
    captureConsole();
    const { cwd, tmp, run, built } = site();
    // The live content needs new code too, so the release's code can't build it.
    gitIn(cwd, "checkout", "-q", "-b", "live", "v1.0.0");
    writeIn(cwd, TALK, "title: Live\nneeds: new code\n");
    const live = commitAll(cwd, "content: live");
    gitIn(cwd, "checkout", "-q", "-");
    gitIn(cwd, "merge", "-q", "-s", "ours", "--no-edit", live);
    writeIn(cwd, TALK, "title: [confirm it]\n");
    const head = commitAll(cwd, "content: held");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    let thrown: unknown;
    try {
      await buildRoot({ run, cwd, tmp, live });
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
    expect(await buildRoot({ run, cwd, tmp: tempDir(), live, contentOnly: true })).toMatchObject({
      site: false,
      content: head,
      waiting: { reason: "held" },
    });
  });

  test("a release whose live content is held by its own check fails too", async () => {
    captureConsole();
    const { cwd, tmp, run, built } = site();
    gitIn(cwd, "checkout", "-q", "-b", "live", "v1.0.0");
    writeIn(cwd, TALK, "title: ⟦Live⟧\n");
    const live = commitAll(cwd, "content: live, held");
    gitIn(cwd, "checkout", "-q", "-");
    gitIn(cwd, "merge", "-q", "-s", "ours", "--no-edit", live);
    writeIn(cwd, TALK, "title: [confirm it]\n");
    const head = commitAll(cwd, "content: held");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    await expect(buildRoot({ run, cwd, tmp, live })).rejects.toThrow(
      `and the live ${live.slice(0, 7)}'s content has 1 held fact by v1.0.0's check`,
    );
    expect(built).toEqual([]);
  });

  test("content the released code can't build waits, when the live content builds", async () => {
    const printed = captureConsole();
    const { cwd, tmp, run, built, release } = site();
    writeIn(cwd, TALK, "title: Second\nneeds: new code\n");
    const head = commitAll(cwd, "content: a new field");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    expect(await buildRoot({ run, cwd, tmp, live: release, contentOnly: true })).toMatchObject({
      site: false,
      content: head,
      waiting: { reason: "build", files: [TALK] },
    });
    expect(printed.log.join("\n")).toContain("doesn't build with v1.0.0's code");
    expect(built).toEqual(["export const code = 1; First"]);
    expect(await buildRoot({ run, cwd, tmp: tempDir(), live: release })).toMatchObject({
      site: true,
      content: release,
      waiting: { reason: "build", commit: head },
    });
  });

  test("the live content's build starts clean, with nothing the failed build left", async () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    writeIn(cwd, TALK, "title: Second\nneeds: new code\n");
    const head = commitAll(cwd, "content: a new field");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", head);
    const leftovers = [
      "apps/web/.astro/data-store.json",
      "apps/web/node_modules/.astro/x.json",
      "apps/web/dist/stale.html",
    ];
    const found: string[][] = [];
    const messy: Run = (cmd, args, opts) => {
      if (cmd === "mise" && args[1] === "build") {
        found.push(leftovers.filter((file) => existsSync(join(opts.cwd, file))));
        for (const file of leftovers) writeIn(opts.cwd, file, "{}");
      }
      return run(cmd, args, opts);
    };
    expect(await buildRoot({ run: messy, cwd, tmp, live: release })).toMatchObject({
      site: true,
      content: release,
    });
    expect(found).toEqual([[], []]);
  });

  test("a build that fails with the live content too, or with none to try, throws", async () => {
    captureConsole();
    const { cwd, tmp, release, head } = site();
    await expect(
      buildRoot({ run: brokenTools, cwd, tmp, live: release, contentOnly: true }),
    ).rejects.toThrow(/neither .* nor the live .* builds with v1\.0\.0's code/);
    await expect(buildRoot({ run: brokenTools, cwd, tmp: tempDir(), live: head })).rejects.toThrow(
      /no other live content to tell why/,
    );
    await expect(
      buildRoot({ run: brokenTools, cwd, tmp: tempDir(), live: release, paused: true }),
    ).rejects.toThrow(/no other live content/);
  });

  test("a try says whether a pull request's content goes live on merge", async () => {
    captureConsole();
    const { cwd, tmp, run } = site();
    expect(await tryContent({ run, cwd, tmp })).toEqual({
      live: true,
      why: "goes live on merge with v1.0.0's code",
    });
    expect(existsSync(join(cwd, "apps/web/dist"))).toBe(false);
    writeIn(cwd, TALK, "needs: new code\n");
    commitAll(cwd, "content: x");
    expect(await tryContent({ run, cwd, tmp: tempDir() })).toEqual({
      live: false,
      why: "waits for a release, or the build itself is broken: it doesn't build with v1.0.0's code (the run's log has the error)",
    });
    writeIn(cwd, TALK, "title: [confirm the year]\n");
    commitAll(cwd, "content: y");
    expect(await tryContent({ run, cwd, tmp: tempDir() })).toEqual({
      live: false,
      why: "waits: 1 held fact in content",
    });
  });
});

/** A content file's path, from the repository's root. */
const contentFile = (file: string): string => `apps/web/src/content/${file}`;

/** A build with these pages, each titled, or with no title element for "". */
const building =
  (pages: Record<string, string>): Run =>
  (cmd, args, opts) => {
    if (cmd !== "mise") return sh(cmd, args, opts);
    if (args[1] === "build")
      for (const [page, title] of Object.entries(pages))
        writeIn(
          opts.cwd,
          `apps/web/dist/${page}index.html`,
          title ? `<title>${title}</title>` : "<p>",
        );
    return "";
  };

describe("what is live, and what changed", { tags: ["sanity"] }, () => {
  test("a content merge deploys when its content differs from what is live and isn't older", async () => {
    const { cwd, release, head } = site();
    expect(await contentChange({ cwd, live: release })).toEqual({ deploy: true, files: [TALK] });
    expect(await contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 9;\n");
    commitAll(cwd, "feat: code only");
    expect(await contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
    gitIn(cwd, "checkout", "-q", release);
    expect(await contentChange({ cwd, live: head })).toEqual({ deploy: false, files: [] });
  });

  test("with nothing live known, the commit's own content change decides", async () => {
    const { cwd } = site();
    unknownLive(cwd);
    expect(await contentChange({ cwd })).toEqual({ deploy: true, files: [TALK] });
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 9;\n");
    commitAll(cwd, "feat: code only");
    expect(await contentChange({ cwd })).toEqual({ deploy: false, files: [] });
    // A first commit has nothing before it to differ from.
    const first = tempRepo({ [TALK]: "title: First\n" });
    gitIn(first, "update-ref", "refs/remotes/origin/main", commitAll(first, "content: first"));
    expect(await contentChange({ cwd: first })).toEqual({ deploy: false, files: [] });
  });

  test("the release's worktree gets the commit's content in place of its own, and keeps its code", async () => {
    captureConsole();
    const cwd = tempRepo({
      "apps/web/src/lib/code.ts": "export const code = 1;\n",
      "apps/web/src/content/old.yaml": "gone\n",
      [TALK]: "title: First\n",
    });
    const release = commitAll(cwd, "feat: first");
    gitIn(cwd, "tag", "v1.0.0");
    writeIn(cwd, "apps/web/src/lib/code.ts", "export const code = 2;\n");
    writeIn(cwd, TALK, "title: Second\n");
    writeIn(cwd, PHOTO, "jpeg");
    gitIn(cwd, "rm", "-q", "apps/web/src/content/old.yaml");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", commitAll(cwd, "content: second"));
    /** What the release's worktree holds when the site is built. */
    const seen: Record<string, string | undefined>[] = [];
    const run: Run = (cmd, args, opts) => {
      if (cmd !== "mise") return sh(cmd, args, opts);
      if (args[1] !== "build") return "";
      const read = (file: string): string | undefined =>
        existsSync(join(opts.cwd, file)) ? readIn(opts.cwd, file) : undefined;
      seen.push({
        talk: read(TALK),
        photo: read(PHOTO),
        old: read("apps/web/src/content/old.yaml"),
        code: read("apps/web/src/lib/code.ts"),
      });
      writeIn(opts.cwd, "apps/web/dist/index.html", "<title>Home</title>");
      return "";
    };
    await buildRoot({ run, cwd, tmp: tempDir(), live: release });
    expect(seen).toEqual([
      {
        talk: "title: Second\n",
        photo: "jpeg",
        old: undefined,
        code: "export const code = 1;\n",
      },
    ]);
    // A commit with no content at all leaves the content folder out.
    gitIn(cwd, "rm", "-rq", "apps/web/src/content");
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", commitAll(cwd, "content: nothing"));
    await buildRoot({ run, cwd, tmp: tempDir(), live: release });
    expect(seen[1]).toEqual({
      talk: undefined,
      photo: undefined,
      old: undefined,
      code: "export const code = 1;\n",
    });
  });

  test("the changed pages are each page named after a changed file or its page folder", async () => {
    captureConsole();
    const cwd = tempRepo({
      [contentFile("gone.yaml")]: "x\n",
      [contentFile("labels.yaml")]: "a\n",
    });
    const release = commitAll(cwd, "feat: first");
    gitIn(cwd, "tag", "v1.0.0");
    for (const file of [
      "studio/albums/antarctica/media.yaml",
      "blog/posts/2024-05-a-post/body.md",
      "lab/recipes/chili/recipe.cook",
      "lab/projects/bench/guide.cook",
      "workshop.yaml",
      "labels.yaml",
      "x.yaml",
    ])
      writeIn(cwd, contentFile(file), "new\n");
    gitIn(cwd, "rm", "-q", contentFile("gone.yaml"));
    gitIn(cwd, "update-ref", "refs/remotes/origin/main", commitAll(cwd, "content: pages"));
    const run = building({
      "": "Home",
      "studio/antarctica/": "Antarctica | Mark",
      "blog/a-post/": "A post",
      "blog/other/": "Other",
      "lab/recipes/chili/": "Chili",
      "lab/projects/bench/": "Bench",
      "workshop/": "Workshop",
      "gone/": "Gone",
    });
    expect((await buildRoot({ run, cwd, tmp: tempDir(), live: release })).pages).toEqual([
      { path: "/blog/a-post/", title: "A post" },
      { path: "/lab/projects/bench/", title: "Bench" },
      { path: "/lab/recipes/chili/", title: "Chili" },
      { path: "/studio/antarctica/", title: "Antarctica | Mark" },
      { path: "/workshop/", title: "Workshop" },
    ]);
    // At most twenty pages are checked, and a page with no title has none to show.
    const many = building(
      Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`p${i}/x/`, ""])),
    );
    const { pages } = await buildRoot({ run: many, cwd, tmp: tempDir(), live: release });
    expect(pages).toHaveLength(20);
    expect(pages[0]?.title).toBe("");
  });
});

describe("the build's defaults", { tags: ["sanity"] }, () => {
  test("runs its commands itself, in the working folder, with the worktree under RUNNER_TEMP", async () => {
    captureConsole();
    const { cwd, tmp, release } = site();
    // A mise on the PATH whose build writes the home page, as the site's does.
    const bin = tempDir({
      mise: '#!/bin/sh\n[ "$2" = build ] || exit 0\nmkdir -p apps/web/dist\necho "<title>Home</title>" > apps/web/dist/index.html\n',
    });
    chmodSync(join(bin, "mise"), 0o755);
    inDir(cwd);
    withEnv({
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      RUNNER_TEMP: tmp,
      GITHUB_STEP_SUMMARY: undefined,
    });
    expect((await buildRoot({ live: release })).site).toBe(true);
    expect(existsSync(join(tmp, "release", TALK))).toBe(true);
    expect(readIn(cwd, "apps/web/dist/index.html")).toBe("<title>Home</title>\n");
  });

  test("with no RUNNER_TEMP, the worktree goes in the system's temp folder, not the checkout", async () => {
    captureConsole();
    const { cwd, run, release } = site();
    withEnv({ RUNNER_TEMP: "", TMPDIR: tempDir(), GITHUB_STEP_SUMMARY: undefined });
    await buildRoot({ run, cwd, live: release });
    expect(existsSync(join(process.env["TMPDIR"] as string, "release", TALK))).toBe(true);
  });
});

describe("placing the build", { tags: ["sanity"] }, () => {
  test("replaces a build already there", async () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    writeIn(cwd, "apps/web/dist/stale.html", "old");
    await buildRoot({ run, cwd, tmp, live: release });
    expect(readIn(cwd, "apps/web/dist/index.html")).toBe("<title>Home</title>");
    expect(existsSync(join(cwd, "apps/web/dist/stale.html"))).toBe(false);
    expect(existsSync(join(tmp, "release/apps/web/dist"))).toBe(false);
  });

  test("copies across file systems, where a rename can't", async () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    renames.fail = "EXDEV";
    await buildRoot({ run, cwd, tmp, live: release });
    expect(readIn(cwd, "apps/web/dist/speaking/genai/index.html")).toBe("<title>Second</title>");
    expect(existsSync(join(tmp, "release/apps/web/dist"))).toBe(false);
  });

  test("any other failure stops the deploy", async () => {
    captureConsole();
    const { cwd, tmp, run, release } = site();
    renames.fail = "EACCES";
    await expect(buildRoot({ run, cwd, tmp, live: release })).rejects.toThrow("EACCES");
  });
});
