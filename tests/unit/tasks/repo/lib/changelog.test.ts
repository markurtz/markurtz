// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The CHANGELOG headings check: [Unreleased] first, then releases newest first, pre-releases
// below their release.
import { describe, expect, test } from "vitest";
import { changelogProblems, main } from "../../../../../.config/mise/tasks/repo/lib/changelog";
import { captureConsole } from "../../../../helpers/console";
import { tempDir, writeIn } from "../../../../helpers/fs";

const LOG = (...headings: string[]): string =>
  `# Changelog\n\n${headings.map((h) => `${h}\n\n- a\n`).join("\n")}`;

describe("changelogProblems", { tags: ["sanity"] }, () => {
  test("accepts releases and pre-releases newest first", () => {
    expect(
      changelogProblems(
        LOG(
          "## [Unreleased]",
          "## [0.3.0] - 2026-03-01",
          "## [0.3.0-rc.2] - 2026-02-20",
          "## [0.3.0-rc.1] - 2026-02-10",
          "## [0.2.10] - 2026-01-01",
          "## [0.2.9] - 2026-01-01",
        ),
      ),
    ).toEqual([]);
  });

  test("[Unreleased] must come first", () => {
    expect(changelogProblems("# C\n")).toEqual(['the first section must be "## [Unreleased]"']);
    expect(changelogProblems(LOG("## [0.1.0] - 2026-01-01"))).toEqual([
      'the first section must be "## [Unreleased]"',
    ]);
  });

  test("names a bad heading, an older version above a newer one, and a later date below", () => {
    expect(
      changelogProblems(
        LOG(
          "## [Unreleased]",
          "## [0.3.0-rc.1] - 2026-02-10",
          "## [0.3.0] - 2026-03-01",
          "## Notes",
          "## [0.1.0] - 2026-04-01",
        ),
      ),
    ).toEqual([
      '"## [0.3.0] - 2026-03-01" must come after "## [0.3.0-rc.1] - 2026-02-10"',
      '"## Notes" is not "## [X.Y.Z] - YYYY-MM-DD"',
      '"## [0.1.0] - 2026-04-01" must come after "## [0.3.0] - 2026-03-01"',
    ]);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("prints each problem with the file, and passes this repo's CHANGELOG", () => {
    const dir = tempDir();
    writeIn(dir, "C.md", LOG("## [0.1.0] - 2026-01-01"));
    const printed = captureConsole();
    expect(main(`${dir}/C.md`)).toBe(1);
    expect(printed.error).toEqual([`${dir}/C.md: the first section must be "## [Unreleased]"`]);
    expect(main()).toBe(0);
  });
});
