// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The jobs that sum up a run see every job they cover. An all-green job (the
// required check) and the ci-failure reporters need every other job of their workflow; each stage
// gate needs the gate before it, and every job sits under some gate. A job left out of `needs`
// can fail without failing the check. NEVER_BLOCKS lists the one job left out on purpose.
import { describe, expect, test } from "vitest";
import { type Job, readWorkflow, type Workflow, workflows } from "../helpers/workflows";

const ALLS_GREEN = /^re-actors\/alls-green@/;
const REPORTER = /^(\.|\$)\/\.github\/workflows\/ci-failure\.yml$/;
const GATE = / gate$/;

const isAllGreen = (j: Job): boolean => j.steps.some((s) => ALLS_GREEN.test(s.uses ?? ""));
const isReporter = (j: Job): boolean => REPORTER.test(j.uses ?? "");
const isGate = (j: Job): boolean => GATE.test(j.name ?? "");

/**
 * Jobs the required check leaves out on purpose, by workflow and id: pr.yml's Released code only
 * reports whether a change to content goes live on merge, which must never block the merge.
 */
const NEVER_BLOCKS = new Set([".github/workflows/pr.yml#released"]);

/**
 * The one event a job's `if:` limits it to with `==`, or none: with an `||` in it the job can
 * run on another event too.
 */
const onlyEvent = (j: Job): string | undefined =>
  (j.if ?? "").includes("||")
    ? undefined
    : /github\.event_name\s*==\s*'([\w-]+)'/.exec(j.if ?? "")?.[1];

/** The events a job's `if:` rules out with `!=`. */
const skipsEvents = (j: Job): string[] =>
  [...(j.if ?? "").matchAll(/github\.event_name\s*!=\s*'([\w-]+)'/g)].map((m) => m[1] ?? "");

/** What a workflow's summing-up jobs miss. */
const gateProblems = (w: Workflow): string[] => {
  const problems: string[] = [];
  const others = (self: Job): Job[] =>
    w.jobs.filter((j) => j.id !== self.id && !isReporter(j) && !isAllGreen(j));
  for (const j of w.jobs.filter(isAllGreen)) {
    const missing = others(j).filter(
      (o) => !j.needs.includes(o.id) && !NEVER_BLOCKS.has(`${w.file}#${o.id}`),
    );
    if (missing.length > 0)
      problems.push(`${w.file}: ${j.id} misses ${missing.map((o) => o.id).join(", ")}`);
  }
  const reporters = w.jobs.filter(isReporter);
  if (reporters.length > 0) {
    const covered = new Set(reporters.flatMap((r) => r.needs));
    // A job that only runs on an event every reporter skips can't be reported, so it's left out.
    const skipped = new Set(
      skipsEvents(reporters[0] as Job).filter((e) =>
        reporters.every((r) => skipsEvents(r).includes(e)),
      ),
    );
    const missing = others(reporters[0] as Job).filter(
      (o) => !covered.has(o.id) && !skipped.has(onlyEvent(o) ?? ""),
    );
    if (missing.length > 0)
      problems.push(`${w.file}: no ci-failure job needs ${missing.map((o) => o.id).join(", ")}`);
  }
  const gates = w.jobs.filter(isGate);
  if (gates.length > 0) {
    for (const [i, g] of gates.entries()) {
      const before = gates[i - 1];
      if (before && !g.needs.includes(before.id))
        problems.push(`${w.file}: ${g.id} doesn't need the gate before it, ${before.id}`);
    }
    const underGate = new Set(gates.flatMap((g) => g.needs));
    const loose = w.jobs.filter((j) => !isGate(j) && !underGate.has(j.id));
    if (loose.length > 0)
      problems.push(`${w.file}: no stage gate needs ${loose.map((j) => j.id).join(", ")}`);
  }
  return problems;
};

describe("gates and reporters cover their jobs", { tags: ["smoke"] }, () => {
  test("the workflows that report their failures are the ones that run unwatched", () => {
    expect(
      workflows()
        .filter((w) => w.jobs.some(isReporter))
        .map((w) => w.file.split("/").pop()),
    ).toEqual(["main.yml", "maintenance.yml", "periodic.yml", "release.yml", "security.yml"]);
  });

  test("a reporter passes on what became of its jobs, whatever that was", () => {
    const reporters = workflows().flatMap((w) => w.jobs.filter(isReporter));
    const status =
      "${{ (contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')) && 'failure' || 'success' }}";
    expect(reporters.filter((r) => r.with["status"] !== status).map((r) => r.id)).toEqual([]);
    expect(reporters.filter((r) => !/\balways\(\)/.test(r.if ?? "")).map((r) => r.id)).toEqual([]);
  });

  test("the required check runs whatever became of its jobs: skipped, it would pass a failure", () => {
    const checks = workflows().flatMap((w) => w.jobs.filter(isAllGreen));
    expect(checks.length).toBeGreaterThan(0);
    expect(checks.filter((j) => !/\balways\(\)/.test(j.if ?? "")).map((j) => j.id)).toEqual([]);
  });

  test.each(workflows().map((w) => [w.file, w] as const))("%s", (_, w) => {
    expect(gateProblems(w)).toEqual([]);
  });
});

/** A sample workflow with these jobs. */
const sample = (jobs: string): Workflow => readWorkflow("s.yml", `on: push\njobs:\n${jobs}`);

/** A ci-failure job that needs these jobs. */
const report = (needs: string): string =>
  `    needs: [${needs}]\n    uses: ./.github/workflows/ci-failure.yml\n`;

describe("gateProblems", { tags: ["sanity"] }, () => {
  const green = `    steps:\n      - uses: re-actors/alls-green@x\n`;

  test("an all-green job that needs every job passes; one that misses a job fails", () => {
    expect(gateProblems(sample(`  a: {}\n  b: {}\n  ok:\n    needs: [a, b]\n${green}`))).toEqual(
      [],
    );
    expect(gateProblems(sample(`  a: {}\n  b: {}\n  ok:\n    needs: [a]\n${green}`))).toEqual([
      "s.yml: ok misses b",
    ]);
  });

  test("a stage gate must need the gate before it, and every job sits under one", () => {
    const jobs = `  q: {}\n  g1:\n    name: One gate\n    needs: [q]\n  t:\n    needs: [g1]\n  g2:\n    name: Two gate\n    needs: [t]\n`;
    expect(gateProblems(sample(jobs))).toEqual(["s.yml: g2 doesn't need the gate before it, g1"]);
    expect(gateProblems(sample(`${jobs}  loose: {}\n`))).toContain(
      "s.yml: no stage gate needs loose",
    );
  });

  test("the ci-failure jobs together need every other job", () => {
    expect(
      gateProblems(sample(`  a: {}\n  b: {}\n  r1:\n${report("a")}  r2:\n${report("b")}`)),
    ).toEqual([]);
    expect(gateProblems(sample(`  a: {}\n  b: {}\n  r1:\n${report("a")}`))).toEqual([
      "s.yml: no ci-failure job needs b",
    ]);
  });

  test("a job that only runs on an event the reporters skip needn't be reported", () => {
    const jobs =
      `  a: {}\n  pr:\n    if: github.event_name == 'pull_request'\n` +
      `  r:\n    if: always() && github.event_name != 'pull_request'\n    needs: [a]\n    uses: ./.github/workflows/ci-failure.yml\n`;
    expect(gateProblems(sample(jobs))).toEqual([]);
  });

  test("a job that can also run on another event is still reported", () => {
    const jobs =
      `  a: {}\n  both:\n    if: github.event_name == 'pull_request' || github.event_name == 'push'\n` +
      `  r:\n    if: always() && github.event_name != 'pull_request'\n    needs: [a]\n    uses: ./.github/workflows/ci-failure.yml\n`;
    expect(gateProblems(sample(jobs))).toEqual(["s.yml: no ci-failure job needs both"]);
  });
});

/** The branches a workflow's pushes run on. */
const pushBranches = (w: Workflow): string[] =>
  ((w.on["push"] as { branches?: string[] } | undefined)?.branches ?? []).map(String);

/**
 * A workflow whose pushes run on more than one branch reports each branch's failures apart: with
 * one issue for all, a passing run on main would close a release branch's failure.
 */
const sharedIssueProblems = (w: Workflow): string[] =>
  pushBranches(w).length > 1
    ? w.jobs
        .filter((j) => isReporter(j) && !/\bgithub\.ref_name\b/.test(String(j.with["key"] ?? "")))
        .map((j) => `${w.file}: ${j.id} must key its issue by branch (github.ref_name)`)
    : [];

/** A sample workflow whose pushes run on these branches, with a ci-failure job. */
const pushedOn = (branches: string, key: string): Workflow =>
  readWorkflow(
    "s.yml",
    `on:\n  push:\n    branches: ${branches}\njobs:\n  a: {}\n  r:\n${report("a")}${key}`,
  );

describe("a failure issue belongs to one branch", { tags: ["smoke"] }, () => {
  test("a workflow that runs on several branches keys its issue by branch", () => {
    expect(workflows().flatMap(sharedIssueProblems)).toEqual([]);
    expect(workflows().filter((w) => pushBranches(w).length > 1).length).toBeGreaterThan(0);
  });

  test("one branch needs no key; several need one that names the branch", () => {
    expect(sharedIssueProblems(pushedOn("[main]", ""))).toEqual([]);
    expect(sharedIssueProblems(pushedOn('[main, "release/*"]', ""))).toEqual([
      "s.yml: r must key its issue by branch (github.ref_name)",
    ]);
    const keyed = "    with:\n      key: ${{ github.ref_name }}\n";
    expect(sharedIssueProblems(pushedOn('[main, "release/*"]', keyed))).toEqual([]);
  });
});

describe("the client Worker goes out only with the site", { tags: ["smoke"] }, () => {
  test("its deploy, and the live check's word that it went out, need both switches", () => {
    const deploy = workflows()
      .find((w) => w.file.endsWith("/workers.yml"))
      ?.jobs.find((j) => j.id === "deploy");
    const client = deploy?.steps.find((s) => /client Worker/.test(s.name ?? "") && s.if);
    const said = deploy?.steps.map((s) => s.env["CLIENT"]).find(Boolean);
    for (const condition of [client?.if, said]) {
      expect(condition).toContain("contains(vars.CLIENT_WORKERS, inputs.environment)");
      expect(condition).toContain("contains(vars.SITE_WORKERS, inputs.environment)");
    }
  });
});

describe("ci.yml's stages overlap", { tags: ["smoke"] }, () => {
  const ci = workflows().find((w) => w.file.endsWith("/ci.yml"));
  const job = (id: string): Job | undefined => ci?.jobs.find((j) => j.id === id);

  test("tests and builds start with the quality jobs, and the functional gate waits for both", () => {
    for (const early of ["test", "build"]) {
      expect(job(early)?.needs).not.toContain("stage-quality");
      expect(job(early)?.if).not.toContain("stage-quality");
    }
    expect(job("stage-functional")?.needs).toEqual(
      expect.arrayContaining(["stage-quality", "test"]),
    );
  });

  test("e2e waits for quality and the build but not the tests, and its gate needs every gate", () => {
    expect(job("e2e")?.needs).toEqual(expect.arrayContaining(["stage-quality", "build"]));
    expect(job("e2e")?.needs).not.toContain("test");
    expect(job("e2e")?.if).toContain("needs.stage-quality.result == 'success'");
    expect(job("stage-build")?.needs).toEqual(
      expect.arrayContaining(["stage-functional", "build"]),
    );
    expect(job("stage-e2e")?.needs).toEqual(expect.arrayContaining(["stage-build", "e2e"]));
  });
});
