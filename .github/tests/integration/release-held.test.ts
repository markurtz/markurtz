// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The release guard as the workflows run it, a command with an exit code: a release stops while
// a held fact remains in the site's code, and this repo's own tree passes. What counts as held,
// what is skipped and what `--content` reads are tested in the script's unit tests.
// @vitest-environment node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { tempRepo } from "@markurtz/testing/fs";

const SCRIPT = resolve(".github/scripts/release.mjs");

/** The guard's exit code and what it printed, in a folder. */
const guard = (cwd?: string): { code: number | null; out: string } => {
  const run = spawnSync(process.execPath, [SCRIPT, "held"], { cwd, encoding: "utf8" });
  return { code: run.status, out: run.stdout + run.stderr };
};

describe("the release guard for held facts", { tags: ["sanity"] }, () => {
  test("passes when no mark remains", () => {
    const dir = tempRepo({
      "apps/web/src/content/a.yaml": "title: Done\n",
      "apps/web/src/a.ts": "x;\n",
    });
    expect(guard(dir)).toEqual({ code: 0, out: "No held facts remain.\n" });
  });

  test("stops on a held fact in code, naming its file and line", () => {
    const { code, out } = guard(
      tempRepo({ "apps/web/src/ui.ts": 'export const s = "[confirm: when]";\n' }),
    );
    expect(code).toBe(1);
    expect(out).toContain("apps/web/src/ui.ts:1: [confirm: when]");
    expect(out).toContain("before a release");
  });

  test("passes on this repo's own tree, so the release job can open its pull request", () => {
    expect(guard()).toEqual({ code: 0, out: "No held facts remain.\n" });
  });
});
