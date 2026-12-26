// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Nothing that waits is dropped. A concurrency group holds one run going and, unless it says
// `queue: max`, one waiting: the next to arrive replaces the one waiting, which is cancelled
// before any of its jobs start, so nothing reports it. That is right where the newer run does
// the older one's work (a pull request's checks). It is wrong for a release's merge, a deploy, a
// failure notice or a scheduled run. So every group that doesn't cancel its runs queues them
// all, unless each run has a group to itself; releases and each site's deploys have their own
// queues; and the daily scans don't share one with main's pushes.
import { describe, expect, test } from "vitest";
import { type Data, readWorkflow, workflows } from "../helpers/workflows";

/** A `concurrency:` block, with where it is. */
interface Group {
  readonly at: string;
  readonly group: string;
  readonly queue: unknown;
  readonly cancels: unknown;
}

const groupOf = (at: string, value: unknown): Group[] => {
  if (typeof value === "string") return [{ at, group: value, queue: undefined, cancels: false }];
  if (!value || typeof value !== "object") return [];
  const block = value as Data;
  return [
    {
      at,
      group: String(block["group"]),
      queue: block["queue"],
      cancels: block["cancel-in-progress"] ?? false,
    },
  ];
};

/** Every concurrency group in the workflows: each workflow's own, and each job's. */
const GROUPS: Group[] = workflows().flatMap((workflow) =>
  groupOf(workflow.file, workflow.data["concurrency"]).concat(
    workflow.jobs.flatMap((job) =>
      groupOf(`${workflow.file} job ${job.id}`, job.data["concurrency"]),
    ),
  ),
);

/** A group no two runs share: it names the run or its commit. */
const OWN = /github\.(?:sha|run_id)\b/;

const workflow = (name: string) => readWorkflow(`.github/workflows/${name}.yml`);
const own = (name: string): Group => {
  const [group] = groupOf(name, workflow(name).data["concurrency"]);
  if (!group) throw new Error(`${name}.yml has no concurrency group`);
  return group;
};

describe("queues", { tags: ["smoke"] }, () => {
  test("the workflows have groups to check", () => {
    expect(GROUPS.length).toBeGreaterThan(10);
  });

  test("a group that doesn't cancel its runs keeps every one that waits", () => {
    const dropping = GROUPS.filter(
      (g) => g.cancels === false && g.queue !== "max" && !OWN.test(g.group),
    ).map((g) => `${g.at}: group ${g.group} needs queue: max`);
    expect(dropping).toEqual([]);
  });

  test("a group that cancels its runs doesn't also queue them, which GitHub refuses", () => {
    expect(
      GROUPS.filter((g) => g.cancels !== false && g.queue !== undefined).map((g) => g.at),
    ).toEqual([]);
  });

  test("each release branch has its own queue, apart from dry runs", () => {
    const { group, queue, cancels } = own("release");
    expect({ queue, cancels }).toEqual({ queue: "max", cancels: false });
    expect(group).toMatch(/^release-\$\{\{ github\.ref_name \}\}/);
    expect(group).toMatch(/inputs\.dry_run && '-dry-run'/);
  });

  test("each site's deploys have their own queue, held by the one workflow that deploys", () => {
    const { group, queue, cancels } = own("workers");
    expect({ queue, cancels }).toEqual({ queue: "max", cancels: false });
    expect(group).toMatch(/^deploy-\$\{\{ inputs\.environment \}\}/);
    // A dry run deploys nothing, so it has a group to itself.
    expect(group).toMatch(/inputs\.dry_run && format\('-dry-run-\{0\}', github\.run_id\)/);
    // No caller puts both sites behind one queue of its own.
    expect(workflow("deploy").data["concurrency"]).toBeUndefined();
    const callers = workflows().flatMap((w) =>
      w.jobs
        .filter((job) => /\/(?:deploy|workers)\.yml$/.test(job.uses ?? ""))
        .map((job) => ({ at: `${w.file} job ${job.id}`, group: job.data["concurrency"] })),
    );
    expect(callers.length).toBeGreaterThan(3);
    expect(callers.filter((c) => c.group !== undefined)).toEqual([]);
  });

  test("the nightly's dev deploy waits for the nightly's CI, and its check stops with the run", () => {
    const jobs = workflow("periodic").jobs;
    const dev = jobs.find((job) => job.id === "dev");
    expect(dev?.needs).toContain("ci");
    expect(dev?.if).toContain("needs.ci.result == 'success'");
    const check = jobs.find((job) => job.id === "dev-check");
    expect(check?.if).toContain("!cancelled()");
    expect(check?.if).not.toContain("always()");
  });

  test("the daily scans wait in a group of their own, not behind main's pushes", () => {
    const { group } = own("security");
    const scans = workflow("security").jobs.find((job) => job.id === "scans");
    const daily = /github\.event\.schedule == '([^']+)'/.exec(scans?.if ?? "")?.[1];
    expect(daily).toBeDefined();
    expect(group).toContain(`github.event.schedule == '${daily}' && '-scans'`);
    expect(Object.values(workflow("security").on["schedule"] as Data[])).toContainEqual({
      cron: daily,
    });
  });

  test("checks started on a branch, as a release pull request's are, replace that branch's older run", () => {
    const { group, cancels } = own("pr");
    expect(cancels).toBe(true);
    // A dispatch has no pull request number: without the branch's name here, each push's run
    // would have a group of its own and the older ones would never stop.
    expect(group).toContain(
      "github.run_attempt == 1 && (github.event.pull_request.number || github.ref_name) || github.sha",
    );
  });
});
