// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// periodic.yml's plan (the level, and skipping a nightly when main is unchanged since the last
// green run) and its Sunday check for runs that failed to start, which no failure notice catches.
import { describe, expect, test } from "vitest";
import { plan, reportStartupFailures } from "../../../scripts/periodic.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { repoFile } from "@markurtz/testing/fs";
import { fakeScript } from "../../helpers/github-script";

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

/** The Sunday schedule, as periodic.yml itself has it. */
const WEEKLY_CRON =
  /- cron: "([^"]+)" # weekly/.exec(repoFile(".github/workflows/periodic.yml"))?.[1] ?? "";
/** The issue's title, and a run's line in it. */
const STARTUP_TITLE = "startup-failure: runs that failed to start";
const LINE = "- [ci #12](https://example.test/runs/12) on `main` at ccccccc, 2026-12-10 (schedule)";

/** The level a run is planned at. */
const level = async (asked: { input?: string; schedule?: string }) =>
  (await plan(fakeScript({ sha: SHA }).api, asked)).level;

describe("plan", { tags: ["sanity"] }, () => {
  test("the asked level wins, then periodic.yml's Sunday schedule, else nightly", async () => {
    expect(WEEKLY_CRON).toMatch(/^\d+ \d+ \* \* 0$/);
    expect(await level({ input: "weekly", schedule: "23 6 * * 1-6" })).toBe("weekly");
    expect(await level({ schedule: WEEKLY_CRON })).toBe("weekly");
    expect(await level({ schedule: "23 6 * * 1-6" })).toBe("nightly");
    expect(await level({})).toBe("nightly");
  });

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
          event: "schedule",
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
      STARTUP_TITLE,
      ["ci-failure"],
    ]);
    expect(args?.["body"]).toContain("2 run(s) since 2026-12-06 failed to start");
    expect(args?.["body"]).toContain("- [periodic #3]");
    // A line names the workflow, run, branch, commit, day and event.
    expect(String(args?.["body"]).split("\n")).toContain(LINE);
    expect(fake.summary()).toContain("Opened [#9](https://example.test/9) for 2 run(s)");
  });

  test("opens nothing when every run started, and adds only new runs to the open issue", async () => {
    const quiet = fakeScript({ lists: { "actions.listWorkflowRunsForRepo": [run("success")] } });
    expect(await reportStartupFailures(quiet.api, { now: NOW })).toBe(0);
    expect(quiet.summary()).toBe("- No run failed to start since 2026-12-06.\n");
    const title = STARTUP_TITLE;
    const listed = run("startup_failure");
    const again = fakeScript({
      lists: {
        "actions.listWorkflowRunsForRepo": [listed],
        "issues.listForRepo": [
          { number: 2, title, html_url: "u", pull_request: {} },
          { number: 3, title, html_url: "https://example.test/3", body: LINE },
        ],
      },
    });
    expect(await reportStartupFailures(again.api, { now: NOW })).toBe(1);
    expect(again.writes).toEqual([]);
    expect(again.summary()).toContain("[#3](https://example.test/3) already lists");
    // A run on another day finds the same issue: it adds the runs not listed yet, in a comment.
    const later = run("startup_failure", {
      run_number: 40,
      html_url: "https://example.test/runs/40",
    });
    const more = fakeScript({
      lists: {
        "actions.listWorkflowRunsForRepo": [listed, later],
        "issues.listForRepo": [
          { number: 3, title, html_url: "https://example.test/3", body: LINE },
        ],
        "issues.listComments": [{ body: "a note" }],
      },
    });
    expect(await reportStartupFailures(more.api, { now: NOW + 3 * 86_400_000 })).toBe(2);
    expect(more.writes).toEqual([
      [
        "issues.createComment",
        {
          owner: "o",
          repo: "r",
          issue_number: 3,
          body: `More runs failed to start:\n\n${LINE.replace("#12", "#40").replace("runs/12", "runs/40")}`,
        },
      ],
    ]);
    expect(more.summary()).toContain("Added 1 run(s) that failed to start to [#3]");
  });

  test("a week with more runs than GitHub lists warns that the oldest were not read", async () => {
    const printed = captureConsole();
    const many = Array.from({ length: 1000 }, () => run("success"));
    const busy = fakeScript({ lists: { "actions.listWorkflowRunsForRepo": many } });
    expect(await reportStartupFailures(busy.api, { now: NOW })).toBe(0);
    expect(printed.log).toEqual([
      "::warning::More than 1000 runs since 2026-12-06: the oldest were not read",
    ]);
  });

  test("counts the week back from now by default", async () => {
    const fake = fakeScript();
    await reportStartupFailures(fake.api);
    expect(fake.reads[0]?.[1]["created"]).toMatch(/^>=\d{4}-\d{2}-\d{2}$/);
  });
});
