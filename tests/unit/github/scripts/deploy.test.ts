// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The Pages site's root: the newest release's build in its own worktree, or main's while there
// is no release, copied into site/ beside main's /dev/ build.
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { buildRoot, main, newestRelease, sh } from "../../../../.github/scripts/deploy.mjs";
import { captureConsole } from "../../../helpers/console";
import { withEnv } from "../../../helpers/env";
import { inDir, readIn, tempDir } from "../../../helpers/fs";

/** A fake command runner: records each call, answers git, and "builds" by writing out/index.html. */
const runner = (tags: string) => {
  const calls: string[] = [];
  const run = (
    cmd: string,
    args: string[],
    { cwd }: { cwd: string; capture?: boolean },
  ): string => {
    calls.push(`${cwd.split("/").pop()}: ${cmd} ${args.join(" ")}`);
    if (cmd === "git" && args[0] === "tag") return tags;
    if (cmd === "git" && args[0] === "rev-parse") return "abc1234\n";
    if (cmd === "git" && args[0] === "worktree") mkdirSync(args[3] as string, { recursive: true });
    if (args.join(" ") === "run build") {
      mkdirSync(join(cwd, "out"), { recursive: true });
      writeFileSync(join(cwd, "out", "index.html"), cwd);
    }
    return "";
  };
  return { run, calls };
};

/** A checkout with main's build already in site/dev/, and a scratch folder. */
const workspace = () => {
  const cwd = tempDir({ "site/dev/index.html": "dev" });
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
      "release: mise run setup",
      "release: mise run build",
      `${here}: git rev-parse --short HEAD`,
    ]);
    expect(readIn(cwd, "site/index.html")).toBe(join(tmp, "release"));
    expect(readIn(cwd, "site/dev/index.html")).toBe("dev");
    expect(readIn(tmp, "summary.md")).toBe("- root: v1.0.0, /dev/: main (abc1234)\n");
  });

  test("with no release yet, the root is main's own build", () => {
    const printed = captureConsole();
    const { cwd, tmp } = workspace();
    const { run, calls } = runner("");
    expect(buildRoot({ run, cwd, tmp })).toBe("main");
    expect(calls.filter((c) => c.includes("mise"))).toEqual([
      `${cwd.split("/").pop()}: mise run build`,
    ]);
    expect(readIn(cwd, "site/index.html")).toBe(cwd);
    expect(existsSync(join(tmp, "release"))).toBe(false);
    expect(printed.log.join("\n")).toContain("No release yet");
    expect(readIn(tmp, "summary.md")).toBe("- root: main, /dev/: main (abc1234)\n");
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
    expect(calls).toContain("release: mise run build");
    expect(existsSync(join(realpathSync(cwd), "site", "index.html"))).toBe(true);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("root builds the root", () => {
    captureConsole();
    const { cwd, tmp } = workspace();
    expect(main(["root"], { run: runner("").run, cwd, tmp })).toBe(0);
    expect(existsSync(join(cwd, "site", "index.html"))).toBe(true);
  });

  test("anything but root prints the usage", () => {
    const printed = captureConsole();
    expect(main([])).toBe(2);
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
    await import("../../../../.github/scripts/deploy.mjs");
    expect(process.exitCode).toBe(2);
    expect(printed.error).toHaveLength(1);
  });
});
