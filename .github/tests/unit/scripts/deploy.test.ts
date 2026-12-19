// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The production site's build: the newest release's, in its own worktree, or main's while there
// is no release, in the checkout's own build folder, with either checkout in the old layout (out/)
// or the new one (apps/web/dist/). The check of what workers.yml deployed.
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  buildRoot,
  checkLive,
  clientPage,
  main,
  moveFolder,
  newestRelease,
  sh,
  siteBuild,
} from "../../../scripts/deploy.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { inDir, readIn, tempDir } from "@markurtz/testing/fs";

/**
 * A fake command runner: records each call, answers git, and "builds" by writing index.html into
 * the folder's site build: out/, or apps/web/dist/ where apps/web/package.json exists. With
 * `newLayout`, the release's worktree is in the new layout.
 */
const runner = (tags: string, { newLayout = false } = {}) => {
  const calls: string[] = [];
  const run = (
    cmd: string,
    args: string[],
    { cwd }: { cwd: string; capture?: boolean },
  ): string => {
    calls.push(`${cwd.split("/").pop()}: ${cmd} ${args.join(" ")}`);
    if (cmd === "git" && args[0] === "tag") return tags;
    if (cmd === "git" && args[0] === "rev-parse") return "abc1234\n";
    if (cmd === "git" && args[0] === "worktree") {
      mkdirSync(args[3] as string, { recursive: true });
      if (newLayout) mkdirSync(join(args[3] as string, "apps", "web"), { recursive: true });
      if (newLayout) writeFileSync(join(args[3] as string, "apps", "web", "package.json"), "{}");
    }
    if (args.join(" ") === "run build --block web") {
      const out = join(cwd, siteBuild(cwd));
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, "index.html"), cwd);
    }
    return "";
  };
  return { run, calls };
};

/** A checkout, and a scratch folder. */
const workspace = () => {
  const cwd = tempDir();
  const tmp = tempDir();
  withEnv({ GITHUB_STEP_SUMMARY: join(tmp, "summary.md") });
  return { cwd, tmp };
};

describe("newestRelease", { tags: ["sanity"] }, () => {
  test("the first tag that isn't a prerelease", () => {
    expect(newestRelease("v2.0.0-rc.1\nv1.2.0\nv1.1.0\n")).toBe("v1.2.0");
    expect(newestRelease("v1.0.0-beta\n")).toBeUndefined();
    expect(newestRelease("")).toBeUndefined();
  });
});

describe("buildRoot", { tags: ["sanity"] }, () => {
  test("builds the newest release in its own worktree for the root", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    const { run, calls } = runner("v1.1.0-rc.1\nv1.0.0\n");
    expect(buildRoot({ run, cwd, tmp })).toBe("v1.0.0");
    const here = cwd.split("/").pop();
    expect(calls).toEqual([
      `${here}: git tag --list v* --sort=-v:refname`,
      `${here}: git worktree add --detach ${join(tmp, "release")} v1.0.0`,
      "release: mise trust --yes",
      "release: mise run setup --block repo --block web",
      "release: mise run build --block web",
      `${here}: git rev-parse --short HEAD`,
    ]);
    expect(readIn(cwd, "out/index.html")).toBe(join(tmp, "release"));
    expect(readIn(tmp, "summary.md")).toBe("- root: v1.0.0\n");
  });

  test("the release's own Worker config replaces main's", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    mkdirSync(join(cwd, "apps/web"), { recursive: true });
    writeFileSync(join(cwd, "apps/web/package.json"), "{}");
    writeFileSync(join(cwd, "apps/web/wrangler.jsonc"), "main's");
    const { run } = runner("v1.0.0\n", { newLayout: true });
    const withConfig: typeof run = (cmd, args, opts) => {
      const out = run(cmd, args, opts);
      if (args[0] === "worktree")
        writeFileSync(join(args[3] as string, "apps/web/wrangler.jsonc"), "the release's");
      return out;
    };
    buildRoot({ run: withConfig, cwd, tmp });
    expect(readIn(cwd, "apps/web/wrangler.jsonc")).toBe("the release's");
    expect(readIn(cwd, "apps/web/dist/index.html")).toBe(join(tmp, "release"));
  });

  test("with no release yet, the root is main's own build", () => {
    const printed = captureConsole();
    const { cwd, tmp } = workspace();
    const { run, calls } = runner("");
    expect(buildRoot({ run, cwd, tmp })).toBe("main");
    expect(calls.filter((c) => c.includes("mise"))).toEqual([
      `${cwd.split("/").pop()}: mise run build --block web`,
    ]);
    expect(readIn(cwd, "out/index.html")).toBe(cwd);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(printed.log.join("\n")).toContain("No release yet");
    expect(readIn(tmp, "summary.md")).toBe("- root: main (abc1234)\n");
  });
});

describe("siteBuild", { tags: ["sanity"] }, () => {
  test("out/ in the old layout, apps/web/dist/ once the site lives in apps/web/", () => {
    expect(siteBuild(tempDir())).toBe("out");
    expect(siteBuild(tempDir({ "apps/web/package.json": "{}" }))).toBe("apps/web/dist");
  });
});

describe("buildRoot across layouts", { tags: ["sanity"] }, () => {
  test("an old-layout release's out/ lands in a new-layout main's apps/web/dist/", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    mkdirSync(join(cwd, "apps", "web"), { recursive: true });
    writeFileSync(join(cwd, "apps", "web", "package.json"), "{}");
    const { run } = runner("v0.2.0\n");
    expect(buildRoot({ run, cwd, tmp })).toBe("v0.2.0");
    expect(readIn(cwd, "apps/web/dist/index.html")).toBe(join(tmp, "release"));
  });

  test("a new-layout release's apps/web/dist/ lands in an old-layout main's out/", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    const { run } = runner("v0.3.0\n", { newLayout: true });
    expect(buildRoot({ run, cwd, tmp })).toBe("v0.3.0");
    expect(readIn(cwd, "out/index.html")).toBe(join(tmp, "release"));
  });

  test("with no release, main's new-layout build is the root", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    mkdirSync(join(cwd, "apps", "web"), { recursive: true });
    writeFileSync(join(cwd, "apps", "web", "package.json"), "{}");
    const { run } = runner("");
    expect(buildRoot({ run, cwd, tmp })).toBe("main");
    expect(readIn(cwd, "apps/web/dist/index.html")).toBe(cwd);
  });
});

/** A fake fetch answering each URL with the statuses given, in turn (the last one repeats). */
const fakeFetch = (answers: Record<string, number[]>) => {
  const asked: string[] = [];
  const get = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const key = `${init?.method ?? "GET"} ${String(url)}`;
    asked.push(key);
    const list = answers[key] ?? [];
    if (!list.length) throw new Error("offline");
    const status = list.length > 1 ? (list.shift() as number) : (list[0] as number);
    return new Response(null, { status });
  };
  return { get: get as typeof fetch, asked };
};
const ORIGIN = "https://dev.markurtz.com";

/** A checkout in apps/web/ whose build has the client page under Studio. */
const studioBuild = (): string => {
  const cwd = tempDir();
  mkdirSync(join(cwd, "apps", "web", "dist", "studio", "clients"), { recursive: true });
  writeFileSync(join(cwd, "apps", "web", "package.json"), "{}");
  writeFileSync(join(cwd, "apps", "web", "dist", "studio", "clients", "index.html"), "");
  return cwd;
};

describe("checkLive", { tags: ["sanity"] }, () => {
  test("passes when the home page, the client page and the Worker's refusal answer", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/`]: [200],
      [`GET ${ORIGIN}/clients/`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(
      await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0, cwd: tempDir() }),
    ).toEqual([]);
    expect(asked).toHaveLength(3);
  });

  test("asks for the client page where the deployed build puts it", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/studio/clients/`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { client: true }, { get, wait: 0, cwd: studioBuild() })).toEqual(
      [],
    );
    expect(asked[0]).toBe(`GET ${ORIGIN}/studio/clients/`);
    expect(clientPage(tempDir())).toBe("/clients/");
  });

  test("looks in the working folder by default", async () => {
    inDir(studioBuild());
    expect(clientPage(process.cwd())).toBe("/studio/clients/");
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/studio/clients/`]: [200],
      [`POST ${ORIGIN}/clients/api/session`]: [403],
    });
    expect(await checkLive(ORIGIN, { client: true }, { get, wait: 0 })).toEqual([]);
    expect(asked[0]).toBe(`GET ${ORIGIN}/studio/clients/`);
  });

  test("tries again while a page is still on its way", async () => {
    const { get, asked } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 503, 200] });
    expect(await checkLive(ORIGIN, { site: true }, { get, wait: 0, cwd: tempDir() })).toEqual([]);
    expect(asked).toHaveLength(3);
  });

  test("names each part that doesn't answer as it should, after five tries", async () => {
    const { get, asked } = fakeFetch({
      [`GET ${ORIGIN}/clients/`]: [404],
      [`POST ${ORIGIN}/clients/api/session`]: [200],
    });
    expect(
      await checkLive(ORIGIN, { site: true, client: true }, { get, wait: 0, cwd: tempDir() }),
    ).toEqual([
      `${ORIGIN}/ answered 0, not 200`,
      `${ORIGIN}/clients/ answered 404, not 200`,
      "the client Worker answered a made-up link with 200, not 403",
    ]);
    expect(asked).toHaveLength(15);
  });

  test("checks nothing when nothing was deployed", async () => {
    const { get, asked } = fakeFetch({});
    expect(await checkLive(ORIGIN, {}, { get, wait: 0, cwd: tempDir() })).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("waits between tries by default", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { get } = fakeFetch({ [`GET ${ORIGIN}/`]: [503, 200] });
    const done = checkLive(ORIGIN, { site: true }, { get, cwd: tempDir() });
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
    const { cwd, tmp } = workspace();
    inDir(cwd);
    withEnv({ RUNNER_TEMP: tmp });
    const { run, calls } = runner("v1.0.0\n");
    buildRoot({ run });
    expect(calls).toContain("release: mise run build --block web");
    expect(existsSync(join(realpathSync(cwd), "out", "index.html"))).toBe(true);
  });

  test("with no RUNNER_TEMP, the worktree goes in the system's temp folder, not the checkout", () => {
    captureConsole();
    const { cwd } = workspace();
    withEnv({ RUNNER_TEMP: "", TMPDIR: tempDir() });
    const { run, calls } = runner("v1.0.0\n");
    buildRoot({ run, cwd });
    const worktree = calls.find((c) => c.includes("worktree")) ?? "";
    expect(worktree).toContain(join(process.env["TMPDIR"] as string, "release"));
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
    const crossDevice = () => {
      throw Object.assign(new Error("EXDEV"), { code: "EXDEV" });
    };
    moveFolder(join(dir, "from"), join(dir, "deep/to"), crossDevice);
    expect(readIn(dir, "deep/to/a/index.html")).toBe("new");
    expect(existsSync(join(dir, "from"))).toBe(false);
  });

  test("any other failure stops the deploy", () => {
    const dir = tempDir({ "from/index.html": "new" });
    const denied = () => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    };
    expect(() => moveFolder(join(dir, "from"), join(dir, "to"), denied)).toThrow("EACCES");
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("root builds the root", async () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    expect(await main(["root"], { run: runner("").run, cwd, tmp })).toBe(0);
    expect(existsSync(join(cwd, "out", "index.html"))).toBe(true);
  });

  test("check passes when what was deployed answers, as the workflow passes its flags", async () => {
    const printed = captureConsole();
    const { get } = fakeFetch({ [`GET ${ORIGIN}/`]: [200] });
    const argv = ["check", `${ORIGIN}/`, "--site=true", "--client=false"];
    expect(await main(argv, { get, wait: 0, cwd: tempDir() })).toBe(0);
    expect(printed.log.join("\n")).toContain("what was deployed answers");
  });

  test("check fails with an error line for each problem", async () => {
    const printed = captureConsole();
    const { get } = fakeFetch({ [`GET ${ORIGIN}/clients/`]: [500] });
    expect(await main(["check", ORIGIN, "--client"], { get, wait: 0, cwd: tempDir() })).toBe(1);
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
