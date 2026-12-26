// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The production deploy's command line: each command reads what is live and passes on what it
// found, writes its outputs, and prints the usage for anything else.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { main } from "../../../scripts/deploy.mjs";
import { asCommand } from "../../helpers/script";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { commitAll, gitIn, readIn, tempDir, tempRepo, writeIn } from "@markurtz/testing/fs";
import {
  API,
  CLIENT_PAGE,
  ORIGIN,
  TALK,
  fakeFetch,
  fakeGithub,
  sha,
  site,
  tryContent,
  type Options,
} from "../../helpers/deploy";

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
    gitIn(cwd, "checkout", "-q", "-b", "release/1.0", release);
    writeIn(cwd, TALK, "title: Patched\n");
    const patch = commitAll(cwd, "content: a release branch's");
    gitIn(cwd, "checkout", "-q", "-");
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
    const deploys: NonNullable<Options["deploys"]> = async ({ keep }) => {
      asked.push(keep("0".repeat(40)), keep(head));
      return ["0".repeat(40), head];
    };
    expect(await main(["changed"], { cwd, deploys })).toBe(0);
    expect(asked).toEqual([false, true]);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\n");
    // With no note on main, the newest release's commit is what is live.
    gitIn(cwd, "tag", "vnext");
    expect(await main(["changed"], { cwd, deploys: async () => ["0".repeat(40)] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\n");
  });

  test("before any deploy noted its content, the newest release's commit is live", async () => {
    captureConsole();
    const { cwd, tmp, release } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), GITHUB_STEP_SUMMARY: undefined });
    gitIn(cwd, "checkout", "-q", release);
    expect(await main(["changed"], { cwd, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\n");
    gitIn(cwd, "checkout", "-q", "-");
    expect(await main(["changed"], { cwd, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\n");
    const untagged = tempRepo({ [TALK]: "title: A\n" });
    gitIn(untagged, "update-ref", "refs/remotes/origin/main", commitAll(untagged, "content: a"));
    expect(await main(["changed"], { cwd: untagged, deploys: async () => [] })).toBe(0);
    expect(readIn(tmp, "out.txt")).toBe("deploy=false\ndeploy=true\ndeploy=false\n");
  });

  test("a checkout fetched without main stops root and changed, saying how to fetch it", async () => {
    const printed = captureConsole();
    const { cwd, tmp, run, built, release } = site();
    withEnv({ GITHUB_OUTPUT: join(tmp, "out.txt"), GITHUB_STEP_SUMMARY: undefined });
    gitIn(cwd, "update-ref", "-d", "refs/remotes/origin/main");
    expect(await main(["changed"], { cwd, deploys: async () => [release] })).toBe(1);
    expect(await main(["root"], { run, cwd, tmp, deploys: async () => [release] })).toBe(1);
    // A pull request's try reads no deploy history, and stops the same way.
    await expect(tryContent({ run, cwd, tmp })).rejects.toThrow("fetch-depth: 0");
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
    const { code, error } = await asCommand("deploy.mjs");
    expect(code).toBe(2);
    expect(error).toHaveLength(1);
  });
});
