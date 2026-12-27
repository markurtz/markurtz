// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What act (`repo:test --int`) can and can't run. A step that only works on GitHub carries
// `if: ${{ !env.ACT }}`, and the steps that do are exactly the kinds SKIPPED lists, so the skip
// list is never longer or shorter than it says. Every event a workflow runs on has a recorded
// fixture in .github/tests/fixtures/events/, and every fixture is one a workflow runs on.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { allSteps, readWorkflow, type Step, where, workflows } from "../helpers/workflows";

/** The recorded events. */
const EVENTS = ".github/tests/fixtures/events";
/** The changes job's outputs: ci.yml's stage jobs. */
const STAGES = ["build", "e2e", "quality", "security", "test"];

/** The kinds of step act skips, each with why it can't run there. */
const SKIPPED = [
  {
    why: "the egress firewall: bullfrog drives the GitHub runner's own network",
    uses: /^bullfrogsec\/bullfrog@/,
  },
  {
    why: "dependency review and CodeQL: GitHub services, with no local stand-in",
    uses: /^(actions\/dependency-review-action|github\/codeql-action\/[\w-]+)@/,
  },
  {
    why: "artifacts: act's artifact server can't take upload-artifact v7 (e2e builds the site itself there)",
    uses: /^actions\/(upload|download)-artifact@/,
  },
  {
    why: "the GitHub API: labels, PR checks and comments, releases, failure issues",
    uses: /^(actions\/github-script|amannn\/action-semantic-pull-request)@/,
    run: /\bgh (api|cache|issue|label|pr|release|run|workflow)\b|\brelease\.mjs (open-release|publish|sync-back)\b/,
  },
] as const;

/** Whether a step is a kind act skips. */
const skippable = (step: Step): boolean =>
  SKIPPED.some(
    (kind) =>
      ("uses" in kind && step.uses !== undefined && kind.uses.test(step.uses)) ||
      ("run" in kind && step.run !== undefined && kind.run.test(step.run)),
  );

/** Whether a step's condition keeps it out of act. */
const guarded = (step: Step): boolean => /!\s*env\.ACT\b/.test(step.if ?? "");

/** What's wrong with a step's act guard, if anything. */
const guardProblem = (step: Step): string | undefined => {
  if (skippable(step) && !guarded(step))
    return `${where(step)}: act can't run this; add !env.ACT to its if`;
  if (!skippable(step) && guarded(step))
    return `${where(step)}: act can run this; drop !env.ACT, or list its kind`;
  return undefined;
};

/** The fixtures, by file name. */
const fixtureFiles = (): string[] => readdirSync(EVENTS).filter((file) => file.endsWith(".json"));

describe("act's skip list", { tags: ["smoke"] }, () => {
  test("every step act can't run is guarded, and no other", () => {
    expect(allSteps().flatMap((step) => guardProblem(step) ?? [])).toEqual([]);
  });
});

describe("the event fixtures", { tags: ["smoke"] }, () => {
  const fixtures = fixtureFiles().map((file) => {
    const { act } = JSON.parse(readFileSync(join(EVENTS, file), "utf8")) as {
      act?: { touch?: string[]; blocks?: Record<string, string[]> };
    };
    return {
      name: file.replace(/\.json$/, ""),
      event: file.split(".")[0] ?? "",
      touch: act?.touch ?? [],
      blocks: act?.blocks,
    };
  });
  // A called workflow runs only from its caller: no event starts it.
  const triggers = new Set(
    workflows().flatMap((w) => Object.keys(w.on).filter((event) => event !== "workflow_call")),
  );

  test("every event a workflow runs on has a fixture", () => {
    const covered = new Set(fixtures.map((f) => f.event));
    expect([...triggers].filter((event) => !covered.has(event)).toSorted()).toEqual([]);
  });

  test("every fixture is an event a workflow runs on", () => {
    expect(fixtures.filter((f) => !triggers.has(f.event)).map((f) => f.name)).toEqual([]);
  });

  test("a fixture's changed files exist", () => {
    expect(
      fixtures.flatMap((f) =>
        f.touch.filter((file) => !existsSync(file)).map((file) => `${f.name}: no file ${file}`),
      ),
    ).toEqual([]);
  });

  test("a fixture's stage lists name exactly the changes job's stages", () => {
    expect(
      fixtures
        .filter(
          (f) =>
            f.blocks && JSON.stringify(Object.keys(f.blocks).toSorted()) !== JSON.stringify(STAGES),
        )
        .map((f) => f.name),
    ).toEqual([]);
  });
});

/** The first step of a sample job. */
const step = (body: string): Step =>
  readWorkflow("s.yml", `on: push\njobs:\n  a:\n    steps:\n${body}`).jobs[0]?.steps[0] as Step;

describe("guardProblem", { tags: ["sanity"] }, () => {
  test.each([
    ["      - uses: bullfrogsec/bullfrog@x\n"],
    ["      - uses: github/codeql-action/init@x\n"],
    ["      - uses: actions/upload-artifact@x\n"],
    ["      - uses: actions/github-script@x\n"],
    ["      - run: gh pr comment 1 --body hi\n"],
    ["      - run: echo $(gh api repos/x/y)\n"],
  ])("%s needs the guard", (body) => {
    expect(guardProblem(step(body))).toMatch(/act can't run this/);
    const withGuard = body.replace("- ", "- if: ${{ !env.ACT && always() }}\n        ");
    expect(guardProblem(step(withGuard))).toBeUndefined();
  });

  test("a step act can run passes bare and fails guarded", () => {
    expect(guardProblem(step("      - run: echo high\n"))).toBeUndefined();
    expect(
      guardProblem(step("      - uses: actions/checkout@x\n        if: ${{ !env.ACT }}\n")),
    ).toMatch(/act can run this/);
  });
});
