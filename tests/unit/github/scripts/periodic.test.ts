// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// periodic.yml's plan (the level, and skipping a nightly when main is unchanged since the last
// green run) and its Sunday check for runs that failed to start, which no failure notice catches.
import { describe, expect, test } from "vitest";
import {
  levelOf,
  plan,
  reportStartupFailures,
  runLine,
  WEEKLY_CRON,
} from "../../../../.github/scripts/periodic.mjs";
import { repoFile } from "../../../helpers/fs";
import { fakeScript } from "../../../helpers/github-script";

const SHA = "a".repeat(40);
const NOW = Date.UTC(2026, 11, 13, 6, 30);
/** A run, as the API lists it. */
const run = (conclusion: string | null, over: Record<string, unknown> = {}) => ({
  name: "ci",
  run_number: 12,
  html_url: "https://example.test/runs/12",
  head_branch: "main",
  head_sha: "c".repeat(40),
  created_at: "2026-12-10T06:23:00Z",
  event: "schedule",
  conclusion,
  ...over,
});

describe("levelOf", { tags: ["sanity"] }, () => {
  test("the asked level wins, then the Sunday schedule, else nightly", () => {
    expect(levelOf({ input: "weekly", schedule: "23 6 * * 1-6" })).toBe("weekly");
    expect(levelOf({ schedule: WEEKLY_CRON })).toBe("weekly");
    expect(levelOf({ schedule: "23 6 * * 1-6" })).toBe("nightly");
    expect(levelOf({})).toBe("nightly");
  });

  test("the weekly schedule is the one periodic.yml has", () => {
    expect(repoFile(".github/workflows/periodic.yml")).toContain(
      `- cron: "${WEEKLY_CRON}" # weekly`,
    );
  });
});

describe("plan", { tags: ["sanity"] }, () => {
  test("a scheduled nightly skips when main's last green run is this commit", async () => {
    const fake = fakeScript({ sha: SHA, workflowRuns: [{ head_sha: SHA }] });
    expect(await plan(fake.api, { schedule: "23 6 * * 1-6" })).toEqual({
      level: "nightly",
      run: false,
    });
    expect(fake.outputs).toEqual({ level: "nightly", run: "false" });
    expect(fake.notices).toEqual(["main is unchanged since the last green run; skipping"]);
    expect(fake.reads).toEqual([
      [
        "actions.listWorkflowRuns",
        {
          owner: "o",
          repo: "r",
          workflow_id: "periodic.yml",
          branch: "main",
          status: "success",
          per_page: 1,
        },
      ],
    ]);
    expect(fake.summary()).toBe("- level: nightly, run: false\n");
  });

  test.each([
    ["main has moved", [{ head_sha: "b".repeat(40) }]],
    ["main has no green run yet", []],
  ])("a nightly runs when %s", async (_, workflowRuns) => {
    const fake = fakeScript({ sha: SHA, workflowRuns });
    expect(await plan(fake.api, {})).toEqual({ level: "nightly", run: true });
  });

  test.each([
    ["a weekly", { schedule: WEEKLY_CRON }],
    ["a level asked for by hand", { input: "nightly" }],
  ])("%s always runs, without asking", async (_, asked) => {
    const fake = fakeScript({ sha: SHA, workflowRuns: [{ head_sha: SHA }] });
    expect((await plan(fake.api, asked)).run).toBe(true);
    expect(fake.reads).toEqual([]);
  });
});

describe("reportStartupFailures", { tags: ["sanity"] }, () => {
  test("a line names the workflow, run, branch, commit, day and event", () => {
    expect(runLine(run("startup_failure"))).toBe(
      "- [ci #12](https://example.test/runs/12) on `main` at ccccccc, 2026-12-10 (schedule)",
    );
  });

  test("opens one issue listing the week's runs that failed to start", async () => {
    const fake = fakeScript({
      lists: {
        "actions.listWorkflowRunsForRepo": [
          run("startup_failure"),
          run("failure"),
          run(null),
          run("startup_failure", { name: "periodic", run_number: 3 }),
        ],
      },
    });
    expect(await reportStartupFailures(fake.api, { now: NOW })).toBe(2);
    expect(fake.reads[0]).toEqual([
      "actions.listWorkflowRunsForRepo",
      { owner: "o", repo: "r", created: ">=2026-12-06", per_page: 100 },
    ]);
    expect(fake.writes).toHaveLength(1);
    const [method, args] = fake.writes[0] ?? [];
    expect([method, args?.["title"], args?.["labels"]]).toEqual([
      "issues.create",
      "startup-failure: week from 2026-12-06",
      ["ci-failure"],
    ]);
    expect(args?.["body"]).toContain("2 run(s) since 2026-12-06 failed to start");
    expect(args?.["body"]).toContain("- [periodic #3]");
    expect(fake.summary()).toContain("Opened [#9](https://example.test/9) for 2 run(s)");
  });

  test("opens nothing when every run started, or this week's issue is already open", async () => {
    const quiet = fakeScript({ lists: { "actions.listWorkflowRunsForRepo": [run("success")] } });
    expect(await reportStartupFailures(quiet.api, { now: NOW })).toBe(0);
    expect(quiet.summary()).toBe("- No run failed to start since 2026-12-06.\n");
    const title = "startup-failure: week from 2026-12-06";
    const again = fakeScript({
      lists: {
        "actions.listWorkflowRunsForRepo": [run("startup_failure")],
        "issues.listForRepo": [
          { number: 2, title, html_url: "u", pull_request: {} },
          { number: 3, title, html_url: "https://example.test/3" },
        ],
      },
    });
    expect(await reportStartupFailures(again.api, { now: NOW })).toBe(1);
    expect(again.writes).toEqual([]);
    expect(again.summary()).toContain("[#3](https://example.test/3) already lists");
  });

  test("counts the week back from now by default", async () => {
    const fake = fakeScript();
    await reportStartupFailures(fake.api);
    expect(fake.reads[0]?.[1]["created"]).toMatch(/^>=\d{4}-\d{2}-\d{2}$/);
  });
});
