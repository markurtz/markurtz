// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The setup action tries the mise install three times: a download host or Sigstore's check can
// fail when a run's jobs all start at once, and a setup flake would otherwise fail the whole pull
// request. mise's own version is pinned, the same in every try. Its caches: the tools, the pnpm
// store, and the Playwright browsers under a key of their own.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { actions, type Step, type Workflow, workflows } from "../helpers/workflows";

const SETUP = ".github/actions/setup";
const MISE = "jdx/mise-action@";

/** A mise version's numbers, to compare two. */
const parts = (v: string): number[] => v.split(".").map(Number);

/** A local action's steps. */
const stepsOf = (dir: string): readonly Step[] => actions().find((a) => a.dir === dir)?.steps ?? [];
const steps = (): readonly Step[] => stepsOf(SETUP);

const workflow = (name: string): Workflow =>
  workflows().find((w) => w.file === `.github/workflows/${name}.yml`) as Workflow;

/** A job's setup step. */
const setsUp = (job: { steps: readonly Step[] }): Step | undefined =>
  job.steps.find((s) => s.uses === `./${SETUP}`);

describe("the setup action's mise install", { tags: ["smoke"] }, () => {
  test("tries twice more, with the same inputs, each only when the one before failed", () => {
    const installs = steps().filter((step) => step.uses?.startsWith(MISE));
    expect(installs).toHaveLength(3);
    const [first, second, last] = installs;
    expect(first?.continueOnError).toBe(true);
    expect(second?.continueOnError).toBe(true);
    expect(last?.continueOnError).toBeUndefined();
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
    const version = String(first?.with["version"]);
    expect(version).toMatch(/^\d{4}\.\d+\.\d+$/);
    const min =
      /^min_version = "([^"]+)"/m.exec(readFileSync(".mise/config.toml", "utf8"))?.[1] ?? "";
    // With no min_version there is nothing to compare, and every version would pass.
    expect(min).toMatch(/^\d{4}\.\d+\.\d+$/);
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
    expect(all.indexOf(show as Step)).toBeGreaterThan(lastInstall);
  });

  test("comes after the firewall action, whose shorter DNS wait every later step gets", () => {
    const all = steps();
    const firewall = all.findIndex((step) => step.uses === "./.github/actions/firewall");
    expect(firewall).toBe(0);
    expect(firewall).toBeLessThan(all.findIndex((step) => step.uses?.startsWith(MISE)));
    const wait = stepsOf(".github/actions/firewall").find((step) =>
      step.run?.includes("RES_OPTIONS=timeout:1"),
    );
    expect(wait?.run).toContain('>> "$GITHUB_ENV"');
  });

  test("saves the tool cache on main, and in a read run only where `save-tools` asks", () => {
    for (const step of steps().filter((s) => s.uses?.startsWith(MISE))) {
      const save = String(step.with["cache_save"]);
      expect(save).toContain("steps.cache.outputs.mode == 'write'");
      expect(save).toMatch(/mode == 'read' && inputs\.save-tools == 'true'/);
    }
    const ci = workflow("ci").jobs;
    expect(ci.filter((job) => setsUp(job)?.with["save-tools"] === true).map((j) => j.id)).toEqual([
      "changes",
    ]);
    // Every other job that sets up starts after it, so it restores what changes saved.
    const early = ci.filter(
      (job) => job.id !== "changes" && setsUp(job) && !job.needs.includes("changes"),
    );
    expect(early.map((job) => job.id)).toEqual([]);
  });
});

describe("the run's tool cache", { tags: ["smoke"] }, () => {
  // act's copy of the workflows drops every cache-mode key its schema rejects, so under act
  // there is nothing here to read; outside act and on GitHub the check runs.
  test.skipIf(Boolean(process.env.ACT))(
    "a pull request's CI may save it, though the rest of pr.yml only reads caches",
    () => {
      const pr = workflow("pr");
      expect(pr.data["cache-mode"]).toBe("read");
      const writers = pr.jobs.filter((job) => job.data["cache-mode"] === "write");
      expect(writers.map((job) => [job.id, job.uses])).toEqual([
        ["ci", "./.github/workflows/ci.yml"],
      ]);
    },
  );
});

const caches = (): Step[] => steps().filter((step) => step.uses?.startsWith("actions/cache"));

const input = (step: Step, key: string): string => String(step.with[key]);

describe("the setup action's package and browser caches", { tags: ["smoke"] }, () => {
  test("the pnpm store and the browsers never share a key", () => {
    const [store, browsers] = [
      caches().filter((step) => input(step, "key").startsWith("node-")),
      caches().filter((step) => input(step, "key").startsWith("playwright-")),
    ];
    expect(store).toHaveLength(2);
    expect(browsers).toHaveLength(2);
    expect(store.length + browsers.length).toBe(caches().length);
    for (const step of store) expect(input(step, "path")).not.toContain("playwright");
    for (const step of browsers) {
      expect(input(step, "path")).toBe("~/.cache/ms-playwright");
      // By the set of browsers, so a level that adds Firefox and WebKit has a cache of its own.
      expect(input(step, "key")).toMatch(/^playwright-\$\{\{ inputs\.browsers \}\}-/);
      expect(input(step, "restore-keys")).toMatch(/^playwright-\$\{\{ inputs\.browsers \}\}-/);
      expect(step.if).toContain("inputs.browsers != ''");
    }
  });

  test("only a restore-only step runs in a read run, and none where the mode is none", () => {
    for (const step of caches()) {
      const restoreOnly = step.uses?.startsWith("actions/cache/restore@") ?? false;
      expect(step.if).toContain(`steps.cache.outputs.mode == '${restoreOnly ? "read" : "write"}'`);
    }
  });

  test("a job names its browsers exactly when it keeps sudo to install them", () => {
    const setups = workflows().flatMap((w) =>
      w.jobs.flatMap((job) =>
        job.steps
          .filter((step) => step.uses === `./${SETUP}`)
          .map((step) => ({ at: `${w.file.split("/").pop()} ${job.id}`, with: step.with })),
      ),
    );
    expect(setups.length).toBeGreaterThan(10);
    const named = setups.filter((s) => s.with["browsers"] !== undefined).map((s) => s.at);
    expect(named.toSorted()).toEqual(["ci.yml e2e", "ci.yml test", "periodic.yml dev-check"]);
    expect(setups.filter((s) => s.with["enable-sudo"] !== undefined).map((s) => s.at)).toEqual(
      named,
    );
    // A block's unit and browser tests name a set only where that block installs a browser.
    const of = (at: string): string => String(setups.find((s) => s.at === at)?.with["browsers"]);
    expect(of("ci.yml test")).toBe("${{ matrix.block == 'web' && 'chromium' || '' }}");
    expect(of("ci.yml e2e")).toContain("matrix.block == 'manage' && 'chromium'");
    expect(of("ci.yml e2e")).toContain("&& 'all' || 'chromium'");
    expect(of("periodic.yml dev-check")).toBe("all");
  });
});
