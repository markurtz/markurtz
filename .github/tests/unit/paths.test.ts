// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a job needs to know about a change's paths is decided once. pr.yml's small first job says
// whether infra/ or content changed, and whether the change may be planned; the Infra plan and
// Released code jobs start, and the plan's environment is entered, only when it says so. The
// build's upload reads the project's folder from the setup action, which found it.
import { describe, expect, test } from "vitest";
import { type Job, type Workflow, workflows } from "../helpers/workflows";

const workflow = (name: string): Workflow =>
  workflows().find((w) => w.file.endsWith(`/${name}`)) as Workflow;
const job = (w: Workflow, id: string): Job => w.jobs.find((j) => j.id === id) as Job;

describe("pr.yml's path decisions", { tags: ["smoke"] }, () => {
  const pr = workflow("pr.yml");
  const labels = job(pr, "labels");
  const outputs = labels.data["outputs"] as Record<string, string>;

  test("one step in the small job detects the paths, and no other job does", () => {
    const detecting = pr.jobs.flatMap((j) =>
      j.steps.filter((s) => s.uses?.startsWith("dorny/paths-filter@")),
    );
    expect(detecting.map((s) => s.job)).toEqual(["labels"]);
    expect(String(detecting[0]?.with["filters"])).toMatch(/infra:\n\s+- "infra\/\*\*"/);
    expect(String(detecting[0]?.with["filters"])).toMatch(
      /content:\n\s+- "apps\/web\/src\/content\/\*\*"/,
    );
  });

  test("the plan runs only for a trusted change to infra/ with INFRA on, said once", () => {
    expect(outputs["plan"]).toBe(
      "${{ steps.filter.outputs.infra == 'true' && vars.INFRA == 'on' && env.TRUSTED == 'true' }}",
    );
    expect((labels.data["env"] as Record<string, string>)["TRUSTED"]).toBe(
      "${{ github.event_name != 'pull_request' || (github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.type != 'Bot') }}",
    );
    const plan = job(pr, "infra-plan");
    expect(plan.if).toBe("${{ needs.labels.outputs.plan == 'true' }}");
    expect(plan.needs).toEqual(["labels"]);
    // The job's own steps carry no condition of their own to miss: only the report's always().
    expect(plan.steps.flatMap((s) => s.if ?? [])).toEqual(["${{ always() }}"]);
    expect(JSON.stringify(plan.data)).not.toMatch(/TRUSTED|vars\.INFRA/);
  });

  test("the released code is tried only for a pull request that changes content", () => {
    expect(outputs["content"]).toBe("${{ steps.filter.outputs.content }}");
    const released = job(pr, "released");
    expect(released.if).toBe(
      "${{ github.event_name == 'pull_request' && needs.labels.outputs.content == 'true' }}",
    );
    expect(released.needs).toEqual(["labels"]);
  });

  test("a plan that had nothing to do doesn't fail the required check", () => {
    const allowed = String(job(pr, "ci-ok").steps[0]?.with["allowed-skips"]);
    expect(allowed).toMatch(/&& 'infra-plan, dependency-review' \|\| 'infra-plan' \}\}$/);
  });
});

describe("the build's upload", { tags: ["smoke"] }, () => {
  test("takes the project's folder from the setup action, not from a guess at apps/", () => {
    const build = job(workflow("ci.yml"), "build");
    const upload = build.steps.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
    expect(upload?.with["path"]).toBe("${{ steps.setup.outputs.project }}/dist/");
    expect(build.steps.find((s) => s.id === "setup")?.uses).toBe("./.github/actions/setup");
  });
});
