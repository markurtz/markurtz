// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The CHANGELOG headings check: [Unreleased] first, then releases newest first, pre-releases
// below their release.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { main } from "../../../../tasks/repo/lib/changelog";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir, writeIn } from "@markurtz/testing/fs";

const LOG = (...headings: string[]): string =>
  `# Changelog\n\n${headings.map((h) => `${h}\n\n- a\n`).join("\n")}`;

/** What the check says of a CHANGELOG with this text, without the file's name. */
const problemsIn = (text: string): string[] => {
  const file = join(tempDir({ "C.md": text }), "C.md");
  const printed = captureConsole();
  expect(main(file)).toBe(printed.error.length > 0 ? 1 : 0);
  return printed.error.map((line) => line.slice(`${file}: `.length));
};

describe("a CHANGELOG's headings", { tags: ["sanity"] }, () => {
  test("accepts releases and pre-releases newest first", () => {
    expect(
      problemsIn(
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

  test("a version is SemVer's and a date is a real day", () => {
    const bad = [
      "## [0.3.0] - 2026-02-31",
      "## [0.2.0] - 2026-13-01",
      "## [01.0.0] - 2026-01-01",
      "## [0.1.0-rc..1] - 2026-01-01",
      "## [0.1.0-01] - 2026-01-01",
      "## [0.1.0-] - 2026-01-01",
    ];
    expect(problemsIn(LOG("## [Unreleased]", ...bad))).toEqual([
      `"${bad[0]}" is dated a day the calendar doesn't have`,
      `"${bad[1]}" is dated a day the calendar doesn't have`,
      ...bad.slice(2).map((line) => `"${line}" is not "## [X.Y.Z] - YYYY-MM-DD"`),
    ]);
    expect(
      problemsIn(
        LOG("## [Unreleased]", "## [1.0.0-rc-1.0a] - 2028-02-29", "## [0.10.0] - 2026-01-01"),
      ),
    ).toEqual([]);
  });

  test("a line under Unreleased is short enough to read, a breaking one and released ones aside", () => {
    const long = `- ${"word ".repeat(48)}end`;
    const text = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "A paragraph may run on, as a summary does. ".repeat(8),
      "",
      "- a short line",
      long,
      `- **Breaking:** ${"a step to say ".repeat(20)}`,
      `- ${"x".repeat(238)}`,
      "",
      "## [0.1.0] - 2026-01-01",
      "",
      long,
      "",
    ].join("\n");
    expect(problemsIn(text)).toEqual([
      `a line under [Unreleased] is 245 characters, over 240: say the change once, as a reader would notice it ("${long.slice(0, 60)}…")`,
    ]);
  });

  test("a heading inside a code block is an example, not a release", () => {
    const text = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "```markdown",
      "## Notes",
      "## [9.9.9] - 2026-01-01",
      "```",
      "",
      "~~~~",
      "## More",
      "```",
      "## Still inside",
      "~~~~",
      "",
      "## [0.1.0] - 2026-01-01",
      "",
    ].join("\n");
    expect(problemsIn(text)).toEqual([]);
    expect(
      problemsIn(text.replace("~~~~\n\n## [0.1.0]", "~~~~\n\n## Loose\n\n## [0.1.0]")),
    ).toEqual(['"## Loose" is not "## [X.Y.Z] - YYYY-MM-DD"']);
  });

  test("[Unreleased] must come first", () => {
    expect(problemsIn("# C\n")).toEqual(['the first section must be "## [Unreleased]"']);
    expect(problemsIn(LOG("## [0.1.0] - 2026-01-01"))).toEqual([
      'the first section must be "## [Unreleased]"',
    ]);
  });

  test("names a bad heading, an older version above a newer one, and a later date below", () => {
    expect(
      problemsIn(
        LOG(
          "## [Unreleased]",
          "## [0.3.0-rc.1] - 2026-02-10",
          "## [0.3.0] - 2026-03-01",
          "## Notes",
          "## [0.1.0] - 2026-04-01",
        ),
      ),
    ).toEqual([
      '"## [0.3.0] - 2026-03-01" must come before "## [0.3.0-rc.1] - 2026-02-10": newest first',
      '"## Notes" is not "## [X.Y.Z] - YYYY-MM-DD"',
      '"## [0.1.0] - 2026-04-01" is dated after "## [0.3.0] - 2026-03-01", the newer release above it',
    ]);
  });

  test("a patch on an older line may be dated after the newer release above it, and nothing else may", () => {
    expect(
      problemsIn(
        LOG(
          "## [Unreleased]",
          "## [0.6.0] - 2026-02-01",
          "## [0.5.1] - 2026-02-10",
          "## [0.5.0] - 2026-01-01",
        ),
      ),
    ).toEqual([]);
    expect(
      problemsIn(LOG("## [Unreleased]", "## [1.0.0] - 2026-02-01", "## [0.9.3] - 2026-03-01")),
    ).toEqual([]);
    // A line's first release, and a patch on the same line, still come no later than the one above.
    expect(
      problemsIn(LOG("## [Unreleased]", "## [0.6.0] - 2026-02-01", "## [0.5.0] - 2026-02-10")),
    ).toEqual([
      '"## [0.5.0] - 2026-02-10" is dated after "## [0.6.0] - 2026-02-01", the newer release above it',
    ]);
    expect(
      problemsIn(LOG("## [Unreleased]", "## [0.6.2] - 2026-02-01", "## [0.6.1] - 2026-02-10")),
    ).toEqual([
      '"## [0.6.1] - 2026-02-10" is dated after "## [0.6.2] - 2026-02-01", the newer release above it',
    ]);
  });

  test("orders pre-releases part by part, numbers as numbers", () => {
    expect(
      problemsIn(
        LOG(
          "## [Unreleased]",
          "## [0.5.0] - 2027-01-03",
          "## [0.5.0-rc.10] - 2027-01-02",
          "## [0.5.0-rc.9] - 2027-01-01",
          "## [0.5.0-rc.2.1] - 2027-01-01",
          "## [0.5.0-rc.2] - 2027-01-01",
          "## [0.5.0-beta] - 2027-01-01",
          "## [0.5.0-alpha.beta] - 2027-01-01",
          "## [0.5.0-alpha.1] - 2027-01-01",
          "## [0.5.0-1] - 2027-01-01",
          "## [0.4.10] - 2026-12-01",
          "## [0.4.9] - 2026-11-01",
        ),
      ),
    ).toEqual([]);
    expect(
      problemsIn(
        LOG("## [Unreleased]", "## [0.5.0-rc.9] - 2027-01-01", "## [0.5.0-rc.10] - 2027-01-02"),
      ),
    ).toEqual([
      '"## [0.5.0-rc.10] - 2027-01-02" must come before "## [0.5.0-rc.9] - 2027-01-01": newest first',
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
