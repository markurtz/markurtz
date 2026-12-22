// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A dry run stops before anything leaves the run. main,
// release, deploy and periodic take a `dry_run` input, and in them every step that pushes,
// tags, publishes, deploys, comments, labels, dispatches or opens an issue is skipped when it's
// set: by `!inputs.dry_run` in its `if:` (or its job's), or by handing DRY_RUN to a script that
// prints what it would do instead. A call to another workflow with the input passes it on.
import { describe, expect, test } from "vitest";
import {
  inputsOf,
  type Job,
  readWorkflow,
  type Step,
  where,
  type Workflow,
  workflows,
} from "../helpers/workflows";

/** The workflows that take `dry_run`. */
const DRY_RUN_WORKFLOWS = [
  ".github/workflows/main.yml",
  ".github/workflows/release.yml",
  ".github/workflows/deploy.yml",
  ".github/workflows/periodic.yml",
  ".github/workflows/workers.yml",
];

/** Shell that leaves the run: writes to git or GitHub. */
const OUTBOUND_SHELL = [
  /\bgit push\b/,
  /\bgh (pr|issue) (create|edit|close|merge|comment|reopen)\b/,
  /\bgh release (create|edit|delete|upload)\b/,
  /\bgh workflow run\b/,
  /\bgh label (create|edit|delete)\b/,
  /\bgh api\b[^\n]*\s(-X\s*(POST|PATCH|PUT|DELETE)|--method\s+(POST|PATCH|PUT|DELETE)|-[fF]\s)/,
  /\bwrangler\s+deploy\b/,
  /(\/\/infra:apply|\btofu\s+apply)\b/,
  /\brelease\.mjs\s+(open-release|publish|sync-back)\b/,
];
/** Actions that leave the run. */
const OUTBOUND_ACTIONS = [/^actions\/labeler@/, /^(\.|\$)\/\.github\/actions\/ci-failure$/];
/** github-script calls that write. */
const OUTBOUND_SCRIPT = /\bgithub\.rest\.\w+\.(create|update|delete|add|remove|set)\w*\(/;

const GUARD = /!\s*inputs\.dry_run\b/;
const HANDED_ON = /\$\{\{\s*inputs\.dry_run\s*\}\}/;
/** A call passes dry_run as a real boolean: a bare `${{ inputs.dry_run }}` is empty on push. */
const PASSED_ON = /\$\{\{\s*inputs\.dry_run\s*==\s*true\s*\}\}/;

/** Whether a step writes outside the run. */
const isOutbound = (step: Step): boolean =>
  OUTBOUND_SHELL.some((r) => r.test(step.run ?? "")) ||
  OUTBOUND_ACTIONS.some((r) => r.test(step.uses ?? "")) ||
  OUTBOUND_SCRIPT.test(step.script ?? "");

/** Whether a step is skipped, or told, in a dry run. */
const isGuarded = (job: Job, step: Step): boolean =>
  GUARD.test(step.if ?? "") ||
  GUARD.test(job.if ?? "") ||
  HANDED_ON.test(String(step.env["DRY_RUN"] ?? ""));

/** The unguarded outbound steps and dry-run-blind calls in one workflow. */
const dryRunProblems = (w: Workflow, takesDryRun: (file: string) => boolean): string[] => [
  ...w.jobs.flatMap((j) =>
    j.steps
      .filter((s) => isOutbound(s) && !isGuarded(j, s))
      .map((s) => `${where(s)}: leaves the run without the dry_run guard`),
  ),
  ...w.jobs
    .filter(
      (j) =>
        j.uses && takesDryRun(j.uses.slice(2)) && !PASSED_ON.test(String(j.with["dry_run"] ?? "")),
    )
    .map(
      (j) => `${where(j)}: ${j.uses} takes dry_run; pass dry_run: \${{ inputs.dry_run == true }}`,
    ),
];

const declaresDryRun = (w: Workflow): boolean =>
  "dry_run" in inputsOf(w, "workflow_call") || "dry_run" in inputsOf(w, "workflow_dispatch");

describe("the dry-run guard", { tags: ["smoke"] }, () => {
  const all = workflows();
  const takes = new Set(all.filter(declaresDryRun).map((w) => w.file));

  test.each(DRY_RUN_WORKFLOWS)("%s takes dry_run on every manual or called trigger", (file) => {
    const w = all.find((x) => x.file === file) as Workflow;
    const events = (["workflow_call", "workflow_dispatch"] as const).filter((e) => e in w.on);
    expect(events.filter((e) => !("dry_run" in inputsOf(w, e)))).toEqual([]);
    expect(events).toContain("workflow_call");
  });

  test.each(DRY_RUN_WORKFLOWS)("%s guards every step that leaves the run", (file) => {
    const w = all.find((x) => x.file === file) as Workflow;
    expect(dryRunProblems(w, (f) => takes.has(f))).toEqual([]);
  });
});

/** A sample workflow that takes dry_run, with these jobs. */
const sample = (jobs: string): Workflow =>
  readWorkflow(
    "s.yml",
    `on:\n  workflow_call:\n    inputs:\n      dry_run: { type: boolean }\njobs:\n${jobs}`,
  );
/** No called workflow takes dry_run. */
const none = (): boolean => false;

describe("dryRunProblems", { tags: ["sanity"] }, () => {
  test.each([
    ["git push origin HEAD"],
    ['gh pr create --title "x"'],
    ['gh release create "v1"'],
    ["gh workflow run pr.yml"],
    ["pnpm exec wrangler deploy --env dev"],
    ["mise run //infra:apply"],
    ["node .github/scripts/release.mjs sync-back v1 main"],
    ['gh api "repos/o/r/git/refs" -f "ref=x"'],
    ['gh issue create --title "x"'],
  ])("%s without the guard fails", (cmd) => {
    expect(dryRunProblems(sample(`  a:\n    steps:\n      - run: ${cmd}\n`), none)).toHaveLength(1);
  });

  test("a guarded step, a guarded job and a step told by DRY_RUN pass; reads are not outbound", () => {
    const jobs =
      `  a:\n    steps:\n      - if: \${{ !inputs.dry_run }}\n        run: git push\n` +
      `      - run: node .github/scripts/release.mjs publish v1\n        env:\n          DRY_RUN: \${{ inputs.dry_run }}\n` +
      `      - run: gh api "repos/o/r/pulls" --jq .\n` +
      `  b:\n    if: \${{ !inputs.dry_run }}\n    steps:\n      - uses: actions/labeler@x\n`;
    expect(dryRunProblems(sample(jobs), none)).toEqual([]);
  });

  test("a writing github-script, and a call that drops dry_run, fail", () => {
    const jobs =
      `  a:\n    steps:\n      - uses: actions/github-script@x\n        with:\n          script: await github.rest.issues.createComment({})\n` +
      `  b:\n    uses: ./.github/workflows/deploy.yml\n`;
    expect(dryRunProblems(sample(jobs), (f) => f === ".github/workflows/deploy.yml")).toEqual([
      "s.yml:8: leaves the run without the dry_run guard",
      "s.yml:12: ./.github/workflows/deploy.yml takes dry_run; pass dry_run: ${{ inputs.dry_run == true }}",
    ]);
  });
});
