// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The template for a new test file (test pass N-036, N-037; tests/README.md). Copy it to the
// mirror of the source file it tests, such as tests/unit/lib/html.test.ts for src/lib/html.ts,
// then replace the import and the examples. This copy is never run.
//
// - One `describe` per export (or component), carrying its intent tag: smoke, sanity or
//   regression, and at most one cadence override (on_pr, on_main, on_nightly or on_weekly).
// - Test titles state the behavior; a plan check goes first in the title ("N-090: ...").
// - Arrange, act, assert. `test.each` where only the data differs.
// - Content comes from tests/helpers/builders.ts; files from tests/helpers/fs.ts. No network
//   (MSW answers anything a test fakes and refuses the rest), no shared state, no whole-page
//   snapshots.
import { describe, expect, test } from "vitest";
import { esc } from "../../src/lib/html";
import { buildPost } from "./builders";

describe("esc", { tags: ["sanity"] }, () => {
  test.each([
    ["<b>", "&lt;b&gt;"],
    ['"quoted"', "&quot;quoted&quot;"],
  ])("escapes %s as %s", (input, output) => {
    expect(esc(input)).toBe(output);
  });

  test("leaves a post's plain title as it is", () => {
    const post = buildPost({ title: "Plain" });
    expect(esc(post.title)).toBe("Plain");
  });
});

describe("a deep case", { tags: ["regression", "on_nightly"] }, () => {
  test("N-000: names the plan check it covers first", () => {
    expect(esc("")).toBe("");
  });
});
