// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// pr.yml's gate: a merge queue entry or a run by hand is full; a PR is full at the weekly level
// with the ci:full label.
import { describe, expect, test } from "vitest";
import { readLabels } from "../../../scripts/pr-labels.mjs";
import { fakeScript } from "../../helpers/github-script";

describe("readLabels", { tags: ["sanity"] }, () => {
  test("reads a PR's live labels, and sets the outputs", async () => {
    const fake = fakeScript({
      lists: {
        "issues.listLabelsOnIssue": [{ name: "ci:full" }],
      },
    });
    await readLabels(fake.api, { event: "pull_request", number: 6 });
    expect(fake.outputs).toEqual({ full: "true", level: "weekly" });
    expect(fake.reads).toEqual([
      ["issues.listLabelsOnIssue", { owner: "o", repo: "r", per_page: 100, issue_number: 6 }],
    ]);
  });

  test("a merge queue run asks the API nothing", async () => {
    const fake = fakeScript();
    await readLabels(fake.api, { event: "merge_group", number: Number.NaN });
    expect(fake.outputs["full"]).toBe("true");
    expect(fake.reads).toEqual([]);
  });

  test.each([
    ["merge_group", [], { full: "true", level: "sanity" }],
    ["workflow_dispatch", ["ci:full"], { full: "true", level: "sanity" }],
    ["pull_request", ["ci:full"], { full: "true", level: "weekly" }],
    ["pull_request", ["ci:fuller"], { full: "false", level: "sanity" }],
  ])("%s with %j", async (event, labels, outputs) => {
    const fake = fakeScript({
      lists: { "issues.listLabelsOnIssue": labels.map((name) => ({ name })) },
    });
    expect(await readLabels(fake.api, { event, number: 6 })).toEqual(outputs);
  });
});
