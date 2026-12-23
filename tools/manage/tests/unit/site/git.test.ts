// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// git and gh as the Site manager runs them: by name with a list of arguments, never a shell.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { must, RunError, runnerIn } from "../../../src/site/git.ts";

describe("running git and gh", { tags: ["smoke"] }, () => {
  test("says what it printed and how it ended, reading its input", async () => {
    const dir = mkdtempSync(join(tmpdir(), "manage-git-"));
    const run = runnerIn(dir);
    expect(await run("git", ["--version"])).toMatchObject({
      code: 0,
      out: expect.stringMatching(/^git version/),
    });
    // An argument is never read by a shell.
    const odd = await run("git", ["hash-object", "--stdin"], { input: "$(touch x); `id`\n" });
    expect(odd.out.trim()).toMatch(/^[0-9a-f]{40}$/);
    const failed = await run("git", ["no-such-command"]);
    expect(failed.code).not.toBe(0);
    expect(failed.err).toMatch(/no-such-command/);
    // One that ends before it reads all its input just ends, by its own code.
    const early = await run("git", ["--version"], { input: "x".repeat(16 * 1024 * 1024) });
    expect(early.code).toBe(0);
  });

  test("a program that can't start ends 127; must names a failure", async () => {
    const run = runnerIn(join(tmpdir(), "no-such-folder-here"));
    const ran = await run("gh", ["--version"]);
    expect(ran.code).toBe(127);
    await expect(must(run, "gh", ["--version"])).rejects.toThrow("gh isn't installed here");
    const dir = mkdtempSync(join(tmpdir(), "manage-git-"));
    await expect(must(runnerIn(dir), "git", ["log", "-1"])).rejects.toBeInstanceOf(RunError);
    await expect(must(runnerIn(dir), "git", ["log", "-1"])).rejects.toThrow(
      /^git log -1 failed: fatal/,
    );
    expect(await must(runnerIn(dir), "git", ["--version"])).toMatch(/^git version/);
    // A failure that printed nothing still reads.
    await expect(must(async () => ({ code: 3, out: "", err: "" }), "gh", ["x"])).rejects.toThrow(
      "gh x failed: ",
    );
  });
});
