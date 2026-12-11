// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// pr.yml's gate: a merge queue entry or a run by hand is full; a PR is full at the weekly level
// with the ci:full label, and marks a change under .github/.
import { describe, expect, test } from "vitest";
import { decide, readLabels } from "../../../../.github/scripts/pr-labels.mjs";
import { fakeScript } from "../../../helpers/github-script";

describe("decide", { tags: ["sanity"] }, () => {
  test.each([
    ["merge_group", [], [], { full: "true", level: "sanity", github: "false" }],
    [
      "workflow_dispatch",
      ["ci:full"],
      [".github/x"],
      { full: "true", level: "sanity", github: "false" },
    ],
    ["pull_request", ["ci:full"], ["src/a.ts"], { full: "true", level: "weekly", github: "false" }],
    [
      "pull_request",
      ["ci:fuller"],
      [".github/workflows/pr.yml"],
      { full: "false", level: "sanity", github: "true" },
    ],
    ["pull_request", [], ["docs/.github/x"], { full: "false", level: "sanity", github: "false" }],
  ])("%s with %j and %j", (event, labels, files, outputs) => {
    expect(decide({ event, labels, files })).toEqual(outputs);
  });
});

describe("readLabels", { tags: ["sanity"] }, () => {
  test("reads a PR's live labels and files, and sets the outputs", async () => {
    const fake = fakeScript({
      lists: {
        "issues.listLabelsOnIssue": [{ name: "ci:full" }],
        "pulls.listFiles": [{ filename: ".github/a.yml" }],
      },
    });
    await readLabels(fake.api, { event: "pull_request", number: 6 });
    expect(fake.outputs).toEqual({ full: "true", level: "weekly", github: "true" });
    expect(fake.reads).toEqual([
      ["issues.listLabelsOnIssue", { owner: "o", repo: "r", per_page: 100, issue_number: 6 }],
      ["pulls.listFiles", { owner: "o", repo: "r", per_page: 100, pull_number: 6 }],
    ]);
  });

  test("a merge queue run asks the API nothing", async () => {
    const fake = fakeScript();
    await readLabels(fake.api, { event: "merge_group", number: Number.NaN });
    expect(fake.outputs["full"]).toBe("true");
    expect(fake.reads).toEqual([]);
  });
});
