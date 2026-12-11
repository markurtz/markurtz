// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The egress firewall lets through what each job's code reaches: conda's channel for the conda
// tools mise installs, and the site's own hosts for the jobs that check the live media, fetch
// citations or load real photos (the deploy's build, and the browser tests from nightly on).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readAction, workflows } from "../../helpers/workflows";

const SETUP = ".github/actions/setup/action.yml";
const SITE_HOSTS = [
  "media.markurtz.com",
  "markurtz.com",
  "www.markurtz.com",
  "markurtz.github.io",
  "scholar.google.com",
];

/** The setup action's firewall list, as written. */
const allowed = (): string => {
  const step = readAction(SETUP).steps.find((s) => s.uses?.startsWith("bullfrogsec/bullfrog@"));
  return String(step?.with["allowed-domains"] ?? "");
};

/** The setup step's `site` input in a workflow's job, or undefined. */
const siteInput = (file: string, job: string): unknown =>
  workflows()
    .find((w) => w.file === file)
    ?.jobs.find((j) => j.id === job)
    ?.steps.find((s) => s.uses === "./.github/actions/setup")?.with["site"];

describe("the egress firewall", { tags: ["smoke"] }, () => {
  test("lets conda's channel through when mise installs a conda tool", () => {
    const conf = readdirSync(".config/mise/conf.d")
      .map((f) => readFileSync(`.config/mise/conf.d/${f}`, "utf8"))
      .join("\n");
    expect(conf).toMatch(/"conda:/);
    expect(
      allowed()
        .split("\n")
        .map((l) => l.trim()),
    ).toContain("conda.anaconda.org");
  });

  test("lets each site host through when `site` is on", () => {
    for (const host of SITE_HOSTS)
      expect(allowed()).toContain(`inputs.site == 'true' && '${host}'`);
  });

  test("the deploy's build and the nightly browser tests turn `site` on", () => {
    expect(siteInput(".github/workflows/deploy.yml", "build")).toBe(true);
    expect(String(siteInput(".github/workflows/ci.yml", "e2e"))).toBe(
      "${{ inputs.level == 'nightly' || inputs.level == 'weekly' }}",
    );
  });
});
