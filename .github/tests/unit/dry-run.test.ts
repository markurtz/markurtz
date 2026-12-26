// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A dry run stops before anything leaves the run. main, release, deploy, workers and periodic
// take a `dry_run` input, and in every workflow that takes one each step that pushes, tags,
// publishes, deploys, comments, labels, dispatches, notes a deploy or opens an issue is skipped
// when it's set: by `!inputs.dry_run` in its `if:` (or its job's), or by handing DRY_RUN to a
// script that prints what it would do instead. A github-script step leaves the run when it
// writes itself or calls a function of .github/scripts/ that does. A call to another workflow
// with the input passes it on.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  inputsOf,
  type Job,
  localPath,
  readWorkflow,
  type Step,
  where,
  type Workflow,
  workflows,
} from "../helpers/workflows";

/** The workflows known to take `dry_run`; the rule covers every workflow that declares it. */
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
  /\bdeploy\.mjs\s+note\b/,
];
/** Actions that leave the run. */
const OUTBOUND_ACTIONS = [/^actions\/labeler@/];
/** Workflows a job calls that leave the run and take no dry_run of their own. */
const OUTBOUND_CALLS = [/^(\.|\$)\/\.github\/workflows\/ci-failure\.yml$/];
/** github-script calls that write. */
const OUTBOUND_SCRIPT = /\bgithub\.rest\.\w+\.(create|update|delete|add|remove|set)\w*\(/;

const GUARD = /!\s*inputs\.dry_run\b/;
const HANDED_ON = /\$\{\{\s*inputs\.dry_run\s*\}\}/;
/** A call passes dry_run as a real boolean: a bare `${{ inputs.dry_run }}` is empty on push. */
const PASSED_ON = /\$\{\{\s*inputs\.dry_run\s*==\s*true\s*\}\}/;

/** A top-level function or constant of a script, with or without `export`. */
const DECLARED = /^(?:export\s+)?(?:async\s+)?(?:function\s*\*?\s*|const\s+)(\w+)/gm;

/**
 * The names a script declares at its top level that write to GitHub: each one whose own code
 * writes, or that calls another one that does.
 */
const writers = (text: string): Set<string> => {
  const found = [...text.matchAll(DECLARED)];
  const bodies = new Map(
    found.map((m, i) => [m[1] as string, text.slice(m.index, found[i + 1]?.index ?? text.length)]),
  );
  const writes = new Set(
    [...bodies].filter(([, body]) => OUTBOUND_SCRIPT.test(body)).map(([name]) => name),
  );
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, body] of bodies)
      if (!writes.has(name) && [...writes].some((w) => new RegExp(`\\b${w}\\(`).test(body))) {
        writes.add(name);
        grew = true;
      }
  }
  return writes;
};

/** A script of .github/scripts/ a github-script step imports, and the names it takes from it. */
const IMPORTED =
  /const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*[`"'][^`"']*\/(\.github\/scripts\/[\w.-]+)[`"']\s*\)/g;

/** A repo script's text, or nothing when no such file exists. */
const repoScript = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

/** Whether a github-script step calls a function of .github/scripts/ that writes to GitHub. */
const callsWriter = (script: string, read: (path: string) => string | undefined): boolean =>
  [...script.matchAll(IMPORTED)].some(([, names, path]) => {
    const text = read(path as string);
    // A script that can't be read is taken to write.
    if (text === undefined) return true;
    const writing = writers(text);
    return (names as string)
      .split(",")
      .map((name) => (name.split(":")[0] as string).trim())
      .some((name) => writing.has(name));
  });

/** Whether a step writes outside the run. */
const isOutbound = (step: Step, read: (path: string) => string | undefined): boolean =>
  OUTBOUND_SHELL.some((r) => r.test(step.run ?? "")) ||
  OUTBOUND_ACTIONS.some((r) => r.test(step.uses ?? "")) ||
  OUTBOUND_SCRIPT.test(step.script ?? "") ||
  callsWriter(step.script ?? "", read);

/** Whether a step is skipped, or told, in a dry run. */
const isGuarded = (job: Job, step: Step): boolean =>
  GUARD.test(step.if ?? "") ||
  GUARD.test(job.if ?? "") ||
  HANDED_ON.test(String(step.env["DRY_RUN"] ?? ""));

/** The unguarded outbound steps and dry-run-blind calls in one workflow. */
const dryRunProblems = (
  w: Workflow,
  takesDryRun: (file: string) => boolean,
  read: (path: string) => string | undefined = repoScript,
): string[] => [
  ...w.jobs.flatMap((j) =>
    j.steps
      .filter((s) => isOutbound(s, read) && !isGuarded(j, s))
      .map((s) => `${where(s)}: leaves the run without the dry_run guard`),
  ),
  ...w.jobs
    .filter((j) => OUTBOUND_CALLS.some((r) => r.test(j.uses ?? "")) && !GUARD.test(j.if ?? ""))
    .map((j) => `${where(j)}: ${j.uses} leaves the run without the dry_run guard`),
  ...w.jobs
    .filter(
      (j) =>
        takesDryRun(localPath(j.uses) ?? "") && !PASSED_ON.test(String(j.with["dry_run"] ?? "")),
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

  test("the workflows that declare dry_run are the known ones", () => {
    expect([...takes].toSorted()).toEqual(DRY_RUN_WORKFLOWS.toSorted());
  });

  test.each([...takes])("%s takes dry_run on every manual or called trigger", (file) => {
    const w = all.find((x) => x.file === file) as Workflow;
    const events = (["workflow_call", "workflow_dispatch"] as const).filter((e) => e in w.on);
    expect(events.filter((e) => !("dry_run" in inputsOf(w, e)))).toEqual([]);
    expect(events).toContain("workflow_call");
  });

  test.each([...takes])("%s guards every step that leaves the run", (file) => {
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
    ["node .github/scripts/deploy.mjs note"],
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

  test("a failure report is called only outside a dry run", () => {
    const call = "    uses: ./.github/workflows/ci-failure.yml\n";
    expect(dryRunProblems(sample(`  r:\n    if: always()\n${call}`), none)).toEqual([
      "s.yml:7: ./.github/workflows/ci-failure.yml leaves the run without the dry_run guard",
    ]);
    expect(
      dryRunProblems(sample(`  r:\n    if: \${{ always() && !inputs.dry_run }}\n${call}`), none),
    ).toEqual([]);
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

/** A job whose one step imports these names from a script. */
const calling = (names: string, guard = ""): Workflow =>
  sample(
    `  a:\n    steps:\n      - uses: actions/github-script@x\n${guard}        with:\n          script: |-\n` +
      `            const { ${names} } = await import(\`\${process.env.GITHUB_WORKSPACE}/.github/scripts/x.mjs\`);\n`,
  );
describe("a github-script step that calls a script", { tags: ["sanity"] }, () => {
  const SCRIPT = [
    "const post = async (github) => {",
    "  await github.rest.issues.createComment({});",
    "};",
    "export const plan = async ({ github }) => {",
    "  await github.paginate(github.rest.issues.listForRepo, {});",
    "};",
    "export const report = async ({ github }) => {",
    "  await post(github);",
    "};",
    "export async function open({ github }) {",
    "  await report({ github });",
    "}",
  ].join("\n");
  const read = (path: string): string | undefined =>
    path === ".github/scripts/x.mjs" ? SCRIPT : undefined;

  test("a function that writes, itself or through another, fails without the guard", () => {
    expect(dryRunProblems(calling("report"), none, read)).toHaveLength(1);
    expect(dryRunProblems(calling("open"), none, read)).toHaveLength(1);
    expect(dryRunProblems(calling("plan, open: go"), none, read)).toHaveLength(1);
  });

  test("a function that only reads passes, and so does a guarded writer", () => {
    expect(dryRunProblems(calling("plan"), none, read)).toEqual([]);
    expect(
      dryRunProblems(calling("report", "        if: ${{ !inputs.dry_run }}\n"), none, read),
    ).toEqual([]);
  });

  test("a script that can't be read is taken to write", () => {
    expect(dryRunProblems(calling("plan"), none, () => undefined)).toHaveLength(1);
  });

  test("the real scripts are read: the startup-failure report and the deploy notice write", () => {
    expect(writers(repoScript(".github/scripts/periodic.mjs") ?? "")).toContain(
      "reportStartupFailures",
    );
    expect(writers(repoScript(".github/scripts/periodic.mjs") ?? "")).not.toContain("plan");
    expect(writers(repoScript(".github/scripts/deploy-notice.mjs") ?? "")).toContain("notice");
  });
});
