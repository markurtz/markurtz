// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The integration builds' setup: a failed build says why, with the build's own output.
// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { buildTarget, type Runner } from "../helpers/build-site";

/** A folder of its own, so the test never clears the builds the other tests read. */
const scratch = (): string => mkdtempSync(join(tmpdir(), "build-site-"));

describe("buildTarget", { tags: ["regression"] }, () => {
  test("a failed build throws with its output, and keeps the original error as the cause", () => {
    const failure = Object.assign(new Error("Command failed: pnpm exec astro build"), {
      stdout: "building pages\n",
      stderr: "src/content/studio/ is not valid\n",
    });
    const run: Runner = () => {
      throw failure;
    };
    let thrown: unknown;
    try {
      buildTarget("dev", run, scratch());
    } catch (error) {
      thrown = error;
    }
    expect((thrown as Error).message).toBe(
      "The dev build failed:\nbuilding pages\nsrc/content/studio/ is not valid\n",
    );
    expect((thrown as Error).cause).toBe(failure);
  });

  test("a build asks for its output, so a failure has some to print", () => {
    const calls: Parameters<Runner>[] = [];
    const root = scratch();
    buildTarget("dev", (...args) => void calls.push(args), root);
    expect(calls[0]?.[1]).toEqual(["exec", "astro", "build", "--outDir", join(root, "dev")]);
    expect(calls[0]?.[2]).toEqual(expect.objectContaining({ stdio: "pipe", encoding: "utf8" }));
  });
});
