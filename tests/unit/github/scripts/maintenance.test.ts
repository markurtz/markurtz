// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The yearly policy review: one issue a year, never a second with the same title, open or closed.
import { describe, expect, test } from "vitest";
import {
  openPolicyReview,
  reviewBody,
  titleFor,
} from "../../../../.github/scripts/maintenance.mjs";
import { fakeScript } from "../../../helpers/github-script";

const NOW = Date.UTC(2027, 0, 2, 9, 19);

describe("openPolicyReview", { tags: ["sanity"] }, () => {
  test("opens this year's review with its checklist and the day to record", async () => {
    const fake = fakeScript({
      lists: { "issues.listForRepo": [{ title: titleFor("2026"), number: 1 }] },
    });
    expect(await openPolicyReview(fake.api, { now: NOW })).toBe(true);
    expect(fake.reads).toEqual([
      ["issues.listForRepo", { owner: "o", repo: "r", state: "all", per_page: 100 }],
    ]);
    expect(fake.writes).toEqual([
      [
        "issues.create",
        {
          owner: "o",
          repo: "r",
          title: "Yearly policy review 2027",
          body: reviewBody("2027-01-02"),
        },
      ],
    ]);
    expect(reviewBody("2027-01-02")).toContain(
      "`last-reviewed` in `.github/security-insights.yml` to 2027-01-02",
    );
    expect(fake.summary()).toBe("- Opened `Yearly policy review 2027`\n");
  });

  test("opens nothing when this year's issue exists, even closed; a PR of that title doesn't count", async () => {
    const title = titleFor("2027");
    const pr = fakeScript({ lists: { "issues.listForRepo": [{ title, pull_request: {} }] } });
    expect(await openPolicyReview(pr.api, { now: NOW })).toBe(true);
    const fake = fakeScript({ lists: { "issues.listForRepo": [{ title, state: "closed" }] } });
    expect(await openPolicyReview(fake.api, { now: NOW })).toBe(false);
    expect(fake.writes).toEqual([]);
    expect(fake.summary()).toBe("- Policy review issue already open for `2027`\n");
  });

  test("uses today by default", async () => {
    const fake = fakeScript();
    await openPolicyReview(fake.api);
    expect(fake.writes[0]?.[1]["title"]).toBe(titleFor(String(new Date().getUTCFullYear())));
  });
});
