// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Renovate merges nothing by itself: every update waits for a person and the required checks, so
// the config holds no rule that turns auto-merge on.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("the Renovate config", { tags: ["smoke"] }, () => {
  test("turns auto-merge on nowhere", () => {
    const text = readFileSync(".github/renovate.json5", "utf8");
    expect(text.split("\n").filter((line) => /^\s*automerge:\s*true\b/.test(line))).toEqual([]);
  });
});
