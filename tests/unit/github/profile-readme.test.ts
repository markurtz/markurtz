// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// GitHub shows .github/README.md, when there is one, in place of the root README.md: on the
// repository's page, and on Mark's profile, which shows this repository's README. The root
// README is the profile, so .github keeps its guide under another name.
import { readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";

/** A README GitHub would pick up, by any letter case or extension. */
const README = /^readme(?:\.[a-z]+)?$/i;

describe("the README GitHub shows", { tags: ["smoke"] }, () => {
  test("is the root one: .github holds no README", () => {
    expect(readdirSync(".github").filter((name) => README.test(name))).toEqual([]);
  });

  test("the root README is there to show", () => {
    expect(readdirSync(".").filter((name) => README.test(name))).toEqual(["README.md"]);
  });
});
