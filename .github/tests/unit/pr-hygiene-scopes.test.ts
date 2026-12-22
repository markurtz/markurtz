// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A pull request title's scope is a block or one of the cross-cutting ones, and its type is one
// release.mjs either files under a CHANGELOG section or leaves out on purpose.
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { repoFile } from "@markurtz/testing/fs";
import { workflows } from "../helpers/workflows";

const CROSS = ["deps", "ci", "docs", "release"];
// content: content goes live without a release, so release.mjs lists it under its own Content
// heading and never bumps the version for it.
const UNLISTED = ["docs", "test", "build", "ci", "chore", "release", "content"];

const semantic = () => {
  const step = workflows()
    .flatMap((w) => w.jobs.flatMap((j) => j.steps))
    .find((s) => s.uses?.startsWith("amannn/action-semantic-pull-request@"));
  const list = (key: string): string[] =>
    String(step?.with[key] ?? "")
      .trim()
      .split("\n");
  return { types: list("types"), scopes: list("scopes") };
};

describe("the pull request title rules", { tags: ["smoke"] }, () => {
  test("allow every block's name as a scope, and the cross-cutting ones", () => {
    const blocks = Object.keys(parse(repoFile(".github/filters.yml")) as object).filter(
      (b) => b !== "all",
    );
    expect(semantic().scopes.toSorted()).toEqual([...blocks, ...CROSS].toSorted());
  });

  test("allow only types the release notes file or skip on purpose", () => {
    const sections = /const SECTIONS = \{([^}]+)\}/.exec(repoFile(".github/scripts/release.mjs"));
    const filed = [...(sections?.[1] ?? "").matchAll(/(\w+):/g)].map((m) => m[1]);
    expect(semantic().types.toSorted()).toEqual([...filed, ...UNLISTED].toSorted());
  });
});
