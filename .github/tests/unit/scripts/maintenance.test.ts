// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The yearly policy review: one issue a year, never a second with the same title, open or closed.
import { describe, expect, test } from "vitest";
import { openPolicyReview } from "../../../scripts/maintenance.mjs";
import { fakeScript } from "../../helpers/github-script";

const NOW = Date.UTC(2027, 0, 2, 9, 19);

describe("openPolicyReview", { tags: ["sanity"] }, () => {
  test("opens this year's review with its checklist and the day to record", async () => {
    const fake = fakeScript({
      lists: { "issues.listForRepo": [{ title: "Yearly policy review 2026", number: 1 }] },
    });
    expect(await openPolicyReview(fake.api, { now: NOW })).toBe(true);
    expect(fake.reads).toEqual([
      // Only issues touched this year are read, not the repo's whole history.
      [
        "issues.listForRepo",
        {
          owner: "o",
          repo: "r",
          state: "all",
          creator: "github-actions[bot]",
          since: "2027-01-01T00:00:00Z",
          per_page: 100,
        },
      ],
    ]);
    expect(fake.writes).toEqual([
      [
        "issues.create",
        {
          owner: "o",
          repo: "r",
          title: "Yearly policy review 2027",
          body: expect.stringContaining(
            "Set `last-reviewed` in `.github/security-insights.yml` to 2027-01-02, and close this issue with the pull request.",
          ),
        },
      ],
    ]);
    // A checklist: every policy to look at is a box to tick.
    expect(String(fake.writes[0]?.[1]["body"]).match(/^- \[ \] /gm)).toHaveLength(4);
    expect(fake.summary()).toBe("- Opened `Yearly policy review 2027`\n");
  });

  test("opens nothing when this year's issue exists, even closed; a PR of that title doesn't count", async () => {
    const title = "Yearly policy review 2027";
    const pr = fakeScript({ lists: { "issues.listForRepo": [{ title, pull_request: {} }] } });
    expect(await openPolicyReview(pr.api, { now: NOW })).toBe(true);
    const fake = fakeScript({ lists: { "issues.listForRepo": [{ title, state: "closed" }] } });
    expect(await openPolicyReview(fake.api, { now: NOW })).toBe(false);
    expect(fake.writes).toEqual([]);
    expect(fake.summary()).toBe("- Policy review issue already exists for `2027`\n");
  });

  test("uses today by default", async () => {
    const fake = fakeScript();
    await openPolicyReview(fake.api);
    expect(fake.writes[0]?.[1]["title"]).toBe(
      `Yearly policy review ${new Date().getUTCFullYear()}`,
    );
  });
});
