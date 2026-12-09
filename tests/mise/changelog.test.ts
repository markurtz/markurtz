// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { problems } from "../../.config/mise/scripts/changelog";

describe("changelog @sanity", () => {
  test("the committed CHANGELOG.md is in order", () => {
    expect(problems(readFileSync("CHANGELOG.md", "utf8"))).toEqual([]);
  });

  test("needs an Unreleased section first", () => {
    expect(problems("# Changelog\n\n## [0.1.0] - 2026-12-01\n")).toEqual([
      'the first section must be "## [Unreleased]"',
    ]);
  });

  test("needs releases newest first, with a version and a date", () => {
    const text = [
      "## [Unreleased]",
      "## [0.1.0] - 2026-12-01",
      "## [0.2.0] - 2026-12-08",
      "## [next]",
    ].join("\n");
    expect(problems(text)).toEqual([
      '"## [0.2.0] - 2026-12-08" must come after "## [0.1.0] - 2026-12-01"',
      '"## [next]" is not "## [X.Y.Z] - YYYY-MM-DD"',
    ]);
  });
});
