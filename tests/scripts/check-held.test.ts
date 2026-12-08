// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { main, report, scanMarks, standIns } from "../../scripts/content/check-held";

/** A repo-shaped folder with the given content and source files. */
const repo = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), "held-"));
  for (const [path, text] of Object.entries({
    "content/media.yaml": "images: []\nfilms: []\n",
    "src/lib/held.ts": "// ⟦defines⟧",
    ...files,
  })) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("content:check-held (N-152)", () => {
  test("lists every mark with its file and line, and skips the file that defines them", () => {
    const root = repo({
      "content/site.yaml": "a: ⟦guess⟧\nb: ok\nc: x [confirm year]\n",
      "src/lib/pages/about.ts": "const s = '[confirm: when]';\n",
    });
    expect(scanMarks(root).map((m) => `${m.file}:${m.line} ${m.kind}`)).toEqual([
      "content/site.yaml:1 guess",
      "content/site.yaml:3 confirm",
      "src/lib/pages/about.ts:1 confirm",
    ]);
  });

  test("counts stand-in photos and films", () => {
    expect(
      standIns(
        "images:\n  - {key: a, standin: true}\n  - {key: b, standin: false}\nfilms:\n  - {key: f, standin: true}\n",
      ),
    ).toEqual([
      { key: "a", kind: "image" },
      { key: "f", kind: "film" },
    ]);
  });

  test("the report ends with the totals", () => {
    expect(
      report([{ file: "a", line: 1, text: "⟦x⟧", kind: "guess" }], [{ key: "p", kind: "image" }])
        .split("\n")
        .at(-1),
    ).toBe("1 held marks in 1 files: 1 guesses, 0 to confirm; 1 stand-in media.");
  });

  test("--launch fails while a mark is left, and passes once none is", () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(main(["--launch"], repo({ "content/site.yaml": "a: ⟦guess⟧\n" }))).toBe(1);
    expect(main([], repo({ "content/site.yaml": "a: ⟦guess⟧\n" }))).toBe(0);
    expect(main(["--launch"], repo({ "content/site.yaml": "a: answered\n" }))).toBe(0);
  });
});
