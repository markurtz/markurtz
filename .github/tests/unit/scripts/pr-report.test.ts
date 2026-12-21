// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one report comment pr-report.yml keeps on a PR: found by its marker among the bot's
// comments, rewritten after each run, and added when it isn't there; its content line.
import { describe, expect, test } from "vitest";
import {
  contentLine,
  MARKER,
  RELEASED_JOB,
  reportBody,
  upsertReport,
} from "../../../scripts/pr-report.mjs";
import { fakeScript } from "../../helpers/github-script";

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

/** pr.yml's Released code job, with the step that ran: "live", "wait" or neither. */
const job = (ran: string) => ({
  name: RELEASED_JOB,
  steps: [
    { name: "Content goes live on merge", conclusion: ran === "live" ? "success" : "skipped" },
    { name: "Content waits for a release", conclusion: ran === "wait" ? "success" : "skipped" },
  ],
});

describe("the content line", { tags: ["sanity"] }, () => {
  test("says whether the content goes live on merge, from the step that ran", () => {
    expect(contentLine([job("live")])).toBe("goes live on markurtz.com when this merges");
    expect(contentLine([job("wait")])).toContain("waits");
    expect(contentLine([job("none")])).toBe("");
    expect(contentLine([{ name: "Other" }])).toBe("");
  });

  test("the report reads the run's jobs and adds the line", async () => {
    const fake = fakeScript({ lists: { "actions.listJobsForWorkflowRun": [job("live")] } });
    expect(await upsertReport(fake.api, { ...RUN, runId: 12 })).toBe("created");
    expect(fake.reads).toContainEqual([
      "actions.listJobsForWorkflowRun",
      { owner: "o", repo: "r", run_id: 12, per_page: 100 },
    ]);
    expect(fake.writes[0]?.[1]).toMatchObject({
      body: `${BODY}\n- **Content:** goes live on markurtz.com when this merges`,
    });
  });
});
