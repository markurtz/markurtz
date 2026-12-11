// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The job summary the workflow scripts share: lines go to $GITHUB_STEP_SUMMARY when there is one.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { addSummary } from "../../../../.github/scripts/summary.mjs";
import { withEnv } from "../../../helpers/env";
import { readIn, tempDir } from "../../../helpers/fs";

describe("addSummary", { tags: ["sanity"] }, () => {
  test("appends each line with a newline", () => {
    const dir = tempDir();
    withEnv({ GITHUB_STEP_SUMMARY: join(dir, "s.md") });
    addSummary(["- one"]);
    addSummary(["- two", "- three"]);
    expect(readIn(dir, "s.md")).toBe("- one\n- two\n- three\n");
  });

  test("writes nothing without a summary file, or without lines", () => {
    const dir = tempDir();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    expect(() => addSummary(["- one"])).not.toThrow();
    withEnv({ GITHUB_STEP_SUMMARY: join(dir, "s.md") });
    addSummary([]);
    expect(existsSync(join(dir, "s.md"))).toBe(false);
  });
});
