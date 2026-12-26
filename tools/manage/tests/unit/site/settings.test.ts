// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// site.yaml as Settings changes it: by key path, over the version read, checked as the site reads
// it, comments kept and laid out by the repo's formatter.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { StaleError } from "../../../src/site/document.ts";
import { siteFileIn, stampOf } from "../../../src/site/files.ts";
import { writeSettings } from "../../../src/site/settings.ts";
import { InputError } from "../../../src/shared/job.ts";
import { scratch } from "../../helpers/media.ts";

const SITE = `# Shared settings.
labels:
  recipes:
    course: [main, side]
weights:
  # Grams in a cup.
  flour: 120
`;

/** A content folder holding only site.yaml. */
const content = (text = SITE): string => {
  const at = scratch();
  writeFileSync(join(at, "site.yaml"), text);
  return at;
};

describe("site.yaml as Settings writes it", { tags: ["smoke"] }, () => {
  test("takes edits by key path, keeping its comments, and drops a key given no value", () => {
    const at = content();
    const now = writeSettings(at, stampOf(SITE), [
      { path: ["weights", "sugar"], value: 200 },
      { path: ["labels", "recipes", "course"], value: ["main", "side", "bread"] },
      { path: ["weights", "flour"], value: "" },
    ]);
    const text = readFileSync(join(at, "site.yaml"), "utf8");
    expect(text).toBe(`# Shared settings.
labels:
  recipes:
    course: [main, side, bread]
weights:
  # Grams in a cup.
  sugar: 200
`);
    expect(now).toEqual({ raw: expect.anything(), stamp: stampOf(text) });
    expect(siteFileIn(at).stamp).toBe(now.stamp);
  });

  test("writes nothing when nothing changes", () => {
    const at = content();
    const now = writeSettings(at, stampOf(SITE), [{ path: ["weights", "flour"], value: 120 }]);
    expect(now.stamp).toBe(stampOf(SITE));
  });

  test("with no settings file yet, the first write makes one over the empty settings it read", () => {
    const at = content();
    rmSync(join(at, "site.yaml"));
    const read = siteFileIn(at);
    const now = writeSettings(at, read.stamp, [{ path: ["weights", "flour"], value: 120 }]);
    expect(now.raw).toMatchObject({ weights: { flour: 120 } });
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toContain("flour: 120");
  });

  test("refuses a stale version, a key with no place, and a result the site refuses", () => {
    const at = content();
    expect(() => writeSettings(at, "old", [{ path: ["weights", "x"], value: 1 }])).toThrow(
      StaleError,
    );
    const stamp = stampOf(SITE);
    expect(() => writeSettings(at, stamp, [{ path: ["title"], value: "x" }])).toThrow(
      "site.yaml has no place for title",
    );
    expect(() => writeSettings(at, stamp, [{ path: ["weights"], value: {} }])).toThrow(InputError);
    expect(() => writeSettings(at, stamp, [{ path: [0, "x"], value: 1 }])).toThrow(InputError);
    expect(() => writeSettings(at, stamp, [{ path: ["weights", "x"], value: "lots" }])).toThrow(
      /^site\.yaml would be refused: /,
    );
    expect(readFileSync(join(at, "site.yaml"), "utf8")).toBe(SITE);
  });

  test("refuses a file that isn't settings", () => {
    const at = content("- a\n");
    expect(() =>
      writeSettings(at, stampOf("- a\n"), [{ path: ["weights", "x"], value: 1 }]),
    ).toThrow("site.yaml isn't a settings file");
  });
});
