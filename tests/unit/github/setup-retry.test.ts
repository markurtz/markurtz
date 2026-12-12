// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The setup action retries the mise install once: its Sigstore check can time out when a run's
// jobs all start at once, and a setup flake would otherwise fail the whole pull request.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

const SETUP = ".github/actions/setup/action.yml";
const MISE = "jdx/mise-action@";

interface RawStep {
  readonly id?: string;
  readonly name?: string;
  readonly uses?: string;
  readonly if?: string;
  readonly run?: string;
  readonly "continue-on-error"?: boolean;
  readonly with?: unknown;
  readonly env?: unknown;
}

const steps = (): RawStep[] =>
  (parse(readFileSync(SETUP, "utf8")) as { runs: { steps: RawStep[] } }).runs.steps;

describe("the setup action's mise install", { tags: ["smoke"] }, () => {
  test("runs once more, with the same inputs, only when the first attempt failed", () => {
    const installs = steps().filter((step) => step.uses?.startsWith(MISE));
    expect(installs).toHaveLength(2);
    const [first, retry] = installs;
    expect(first?.["continue-on-error"]).toBe(true);
    expect(retry?.["continue-on-error"]).toBeUndefined();
    expect(retry?.if).toBe(`steps.${first?.id}.outcome == 'failure'`);
    expect(retry?.uses).toBe(first?.uses);
    expect(retry?.with).toEqual(first?.with);
    expect(retry?.env).toEqual(first?.env);
  });

  test("when the retry fails too, prints the firewall's log without command lines", () => {
    const all = steps();
    const show = all.find((step) => step.name === "Show what the firewall saw");
    const first = all.find((step) => step.uses?.startsWith(MISE));
    expect(show?.if).toBe(`failure() && steps.${first?.id}.outcome == 'failure'`);
    expect(show?.run).toContain("/var/log/gha-agent/connections.log");
    expect(show?.run).not.toMatch(/commandLine|executablePath/);
    const lastInstall = all.findLastIndex((step) => step.uses?.startsWith(MISE));
    expect(all.indexOf(show as RawStep)).toBeGreaterThan(lastInstall);
  });

  test("comes after the shorter DNS wait, which every later step gets", () => {
    const all = steps();
    const wait = all.findIndex((step) => step.run?.includes("RES_OPTIONS=timeout:1"));
    expect(wait).toBeGreaterThanOrEqual(0);
    expect(all[wait]?.run).toContain('>> "$GITHUB_ENV"');
    expect(wait).toBeLessThan(all.findIndex((step) => step.uses?.startsWith(MISE)));
  });
});
