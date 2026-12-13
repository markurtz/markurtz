// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The setup action tries the mise install three times: a download host or Sigstore's check can
// fail when a run's jobs all start at once, and a setup flake would otherwise fail the whole pull
// request. mise's own version is pinned, the same in every try.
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

/** A mise version's numbers, to compare two. */
const parts = (v: string): number[] => v.split(".").map(Number);

const steps = (): RawStep[] =>
  (parse(readFileSync(SETUP, "utf8")) as { runs: { steps: RawStep[] } }).runs.steps;

describe("the setup action's mise install", { tags: ["smoke"] }, () => {
  test("tries twice more, with the same inputs, each only when the one before failed", () => {
    const installs = steps().filter((step) => step.uses?.startsWith(MISE));
    expect(installs).toHaveLength(3);
    const [first, second, last] = installs;
    expect(first?.["continue-on-error"]).toBe(true);
    expect(second?.["continue-on-error"]).toBe(true);
    expect(last?.["continue-on-error"]).toBeUndefined();
    expect(second?.if).toBe(`steps.${first?.id}.outcome == 'failure'`);
    expect(last?.if).toBe(`steps.${second?.id}.outcome == 'failure'`);
    for (const retry of [second, last]) {
      expect(retry?.uses).toBe(first?.uses);
      expect(retry?.with).toEqual(first?.with);
      expect(retry?.env).toEqual(first?.env);
    }
  });

  test("pins mise's own version, no older than the config's min_version", () => {
    const first = steps().find((step) => step.uses?.startsWith(MISE));
    const version = String((first?.with as Record<string, unknown> | undefined)?.["version"]);
    expect(version).toMatch(/^\d{4}\.\d+\.\d+$/);
    const min =
      /^min_version = "([^"]+)"/m.exec(readFileSync(".mise/config.toml", "utf8"))?.[1] ?? "";
    const [a, b] = [parts(version), parts(min)];
    const cmp = a.map((n, i) => n - (b[i] ?? 0)).find((d) => d !== 0) ?? 0;
    expect(cmp).toBeGreaterThanOrEqual(0);
  });

  test("when every try fails, marks the install failed and prints the firewall's log without command lines", () => {
    const all = steps();
    const show = all.find((step) => step.name === "Show what the firewall saw");
    const last = all.findLast((step) => step.uses?.startsWith(MISE));
    expect(show?.if).toBe(`failure() && steps.${last?.id}.outcome == 'failure'`);
    expect(show?.run).toContain('touch "$RUNNER_TEMP/egress/install-failed"');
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

  test("saves the tool cache on main, and in a read run only where `save-tools` asks", () => {
    for (const step of steps().filter((s) => s.uses?.startsWith(MISE)))
      expect((step.with as Record<string, unknown>)["cache_save"]).toBe(
        "${{ steps.cache.outputs.mode == 'write' || (steps.cache.outputs.mode == 'read' && inputs.save-tools == 'true') }}",
      );
    const ci = parse(readFileSync(".github/workflows/ci.yml", "utf8")) as {
      jobs: Record<string, { needs?: string[]; steps?: RawStep[] }>;
    };
    const saving = Object.entries(ci.jobs).filter(([, job]) =>
      job.steps?.some(
        (s) =>
          s.uses === "./.github/actions/setup" &&
          (s.with as Record<string, unknown>)?.["save-tools"] === true,
      ),
    );
    expect(saving.map(([id]) => id)).toEqual(["changes"]);
    // Every other job that sets up starts after it, so it restores what changes saved.
    const early = Object.entries(ci.jobs).filter(
      ([id, job]) =>
        id !== "changes" &&
        job.steps?.some((s) => s.uses === "./.github/actions/setup") &&
        !job.needs?.includes("changes"),
    );
    expect(early.map(([id]) => id)).toEqual([]);
  });
});

describe("the run's tool cache", { tags: ["smoke"] }, () => {
  // act's copy of the workflows drops every cache-mode key its schema rejects, so under act
  // there is nothing here to read; outside act and on GitHub the check runs.
  test.skipIf(Boolean(process.env.ACT))(
    "a pull request's CI may save it, though the rest of pr.yml only reads caches",
    () => {
      const pr = parse(readFileSync(".github/workflows/pr.yml", "utf8")) as {
        "cache-mode": string;
        jobs: Record<string, { uses?: string; "cache-mode"?: string }>;
      };
      expect(pr["cache-mode"]).toBe("read");
      const writers = Object.entries(pr.jobs).filter(([, job]) => job["cache-mode"] === "write");
      expect(writers.map(([id, job]) => [id, job.uses])).toEqual([
        ["ci", "./.github/workflows/ci.yml"],
      ]);
    },
  );
});
