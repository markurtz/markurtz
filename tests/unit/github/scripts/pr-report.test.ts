// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The one report comment pr-report.yml keeps on a PR: found by its marker among the bot's
// comments, rewritten after each run, and added when it isn't there.
import { describe, expect, test } from "vitest";
import { MARKER, reportBody, upsertReport } from "../../../../.github/scripts/pr-report.mjs";
import { fakeScript } from "../../../helpers/github-script";

const RUN = { number: 4, conclusion: "success", runUrl: "https://example.test/run" };
const BODY = reportBody(RUN);

describe("upsertReport", { tags: ["sanity"] }, () => {
  test("the report starts with its marker and links the run", () => {
    expect(BODY).toBe(`${MARKER}\n### PR report\n\n- **CI:** [success](https://example.test/run)`);
  });

  test("rewrites the bot's own report comment", async () => {
    const fake = fakeScript({
      lists: {
        "issues.listComments": [
          { id: 1, user: { type: "User" }, body: `${MARKER} quoted by a person` },
          { id: 2, user: { type: "Bot" }, body: "another bot" },
          { id: 3, user: { type: "Bot" }, body: `${MARKER}\nold` },
        ],
      },
    });
    expect(await upsertReport(fake.api, RUN)).toBe("updated");
    expect(fake.writes).toEqual([
      ["issues.updateComment", { owner: "o", repo: "r", comment_id: 3, body: BODY }],
    ]);
  });

  test("adds the report when the bot has none yet", async () => {
    const fake = fakeScript({
      lists: { "issues.listComments": [{ id: 1, user: null, body: null }] },
    });
    expect(await upsertReport(fake.api, RUN)).toBe("created");
    expect(fake.writes).toEqual([
      ["issues.createComment", { owner: "o", repo: "r", issue_number: 4, body: BODY }],
    ]);
  });
});
