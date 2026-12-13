// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The repo-root setup starts a test file in the repo's root.
import { realpathSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { inDir, REPO, tempDir } from "../../src/fs";

describe("repo-root", { tags: ["sanity"] }, () => {
  test("moves the test into the repo's root", async () => {
    inDir(tempDir());
    await import("../../src/repo-root");
    expect(realpathSync(process.cwd())).toBe(realpathSync(REPO));
  });
});
