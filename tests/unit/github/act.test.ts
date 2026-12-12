// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// What act (`repo:test --int`) can and can't run. A step that only works on GitHub carries
// `if: ${{ !env.ACT }}`, and the steps that do are exactly the kinds SKIPPED lists, so the skip
// list is never longer or shorter than it says. Every event a workflow runs on has a recorded
// fixture in tests/fixtures/events/, and every fixture is one a workflow runs on. The job
// containers go through the egress proxy, and a host it refuses fails the run.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { JOBS } from "../../../.github/scripts/blocks.mjs";
import {
  eventsOf,
  EVENTS,
  LOGS,
  main,
  networkFlags,
  readFixture,
  REFUSED,
  refusalLine,
  refusedHosts,
  type Run,
  type StartProxy,
} from "../../../.mise/tasks/repo/lib/act";
import { captureConsole } from "../../helpers/console";
import { tempDir } from "../../helpers/fs";
import { allSteps, readWorkflow, type Step, where, workflows } from "../../helpers/workflows";

/** The kinds of step act skips, each with why it can't run there. */
export const SKIPPED = [
  {
    why: "the egress firewall: bullfrog drives the GitHub runner's own network",
    uses: /^bullfrogsec\/bullfrog@/,
  },
  {
    why: "dependency review and CodeQL: GitHub services, with no local stand-in",
    uses: /^(actions\/dependency-review-action|github\/codeql-action\/[\w-]+)@/,
  },
  {
    why: "the Pages upload and deploy: GitHub's Pages environment and its OIDC token",
    uses: /^actions\/(upload-pages-artifact|deploy-pages)@/,
  },
  {
    why: "artifacts: act's artifact server can't take upload-artifact v7 (e2e builds the site itself there)",
    uses: /^actions\/(upload|download)-artifact@/,
  },
  {
    why: "the GitHub API: labels, PR checks and comments, releases, failure issues",
    uses: /^(actions\/(labeler|github-script)|amannn\/action-semantic-pull-request)@/,
    run: /\bgh (api|cache|issue|label|pr|release|run|workflow)\b|\brelease\.mjs (open-release|publish|sync-back)\b/,
  },
  {
    why: "the deployed site's check: it fetches the address the Pages deploy returns",
    run: /\$PAGE_URL\b/,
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
export const guardProblem = (step: Step): string | undefined => {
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
  const fixtures = fixtureFiles().map((file) =>
    readFixture(file, readFileSync(join(EVENTS, file), "utf8")),
  );
  const triggers = new Set(workflows().flatMap((w) => eventsOf(w.text)));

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
    const stages = Object.keys(JOBS).toSorted();
    expect(
      fixtures
        .filter(
          (f) =>
            f.blocks && JSON.stringify(Object.keys(f.blocks).toSorted()) !== JSON.stringify(stages),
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
    ["      - uses: actions/deploy-pages@x\n"],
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

describe("networkFlags", { tags: ["sanity"] }, () => {
  const flags = networkFlags(8123, 9456);
  /** The `--env` values, by name. */
  const env = Object.fromEntries(
    flags.flatMap((flag, i) =>
      flag === "--env" ? [(flags[i + 1] ?? "").split(/=(.*)/s).slice(0, 2)] : [],
    ),
  );

  test("sends every proxy variable to the proxy on the host", () => {
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"])
      expect(env[name]).toBe("http://host.docker.internal:8123");
  });

  test("keeps local addresses and the host's own servers off the proxy", () => {
    for (const name of ["NO_PROXY", "no_proxy"])
      expect(env[name]).toBe("localhost,127.0.0.1,::1,host.docker.internal");
  });

  test("names the host on Linux too, and serves act's cache where the containers reach it", () => {
    expect(flags.join(" ")).toContain(
      "--container-options --add-host=host.docker.internal:host-gateway",
    );
    expect(flags.join(" ")).toContain(
      "--cache-server-addr 0.0.0.0 --cache-server-port 9456 " +
        "--cache-server-external-url http://host.docker.internal:9456",
    );
  });
});

describe("refusedHosts", { tags: ["sanity"] }, () => {
  test("lists each host once, in order, less the unneeded ones", () => {
    const log = "b.example.com\na.example.com\n\nb.example.com\nx.noise.net\n";
    expect(refusedHosts(log, ["*.noise.net"])).toEqual(["b.example.com", "a.example.com"]);
  });

  test("says which line to add", () => {
    expect(refusalLine("cdn.example.com")).toBe(
      "✗ network: cdn.example.com was refused (not in .github/egress-hosts.txt). " +
        "Add: cdn.example.com                 <why the job needs it>",
    );
  });
});

/** A repo with one workflow, a plan fixture and a changes-job fixture. */
const repo = (): string =>
  tempDir({
    ".config/act/actrc": "--pull=false\n",
    ".github/egress-hosts.txt": "[github]\ngithub.com  Checkout\n[unneeded]\n*.noise.net  Noise\n",
    ".github/workflows/ci.yml": "on: workflow_dispatch\njobs: {}\n",
    "tests/fixtures/events/workflow_dispatch.json": JSON.stringify({ act: { blocks: {} } }),
  });

/** A fake shell whose act runs make the proxy refuse `hosts`; it keeps each act call's args. */
const fake = (root: string, hosts: readonly string[], acts: string[][]): Run => {
  return (cmd, args, opts) => {
    if (cmd === "act") {
      acts.push([...args]);
      if (opts?.log) writeFileSync(opts.log, "");
      for (const host of hosts) appendFileSync(join(root, LOGS, REFUSED), `${host}\n`);
    }
    return { status: 0, stdout: "" };
  };
};

/** A proxy that never listens, and records that it was stopped. */
const proxy =
  (stops: string[]): StartProxy =>
  (hosts) => {
    expect(readFileSync(hosts, "utf8")).toContain("[github]");
    return Promise.resolve({ port: 8123, stop: () => void stops.push("stopped") });
  };

describe("main", { tags: ["sanity"] }, () => {
  test("passes when the proxy refused nothing, and gives only the container runs the proxy", async () => {
    const root = repo();
    const acts: string[][] = [];
    const stops: string[] = [];
    const printed = captureConsole();
    expect(await main([], root, fake(root, [], acts), {}, proxy(stops))).toBe(0);
    expect(stops).toEqual(["stopped"]);
    const [planRun, changesRun] = acts;
    expect(planRun).toContain("-n");
    expect(planRun).not.toContain("--container-options");
    expect(changesRun).toContain("HTTPS_PROXY=http://host.docker.internal:8123");
    expect(printed.log.at(-1)).toBe("act: 2 of 2 passed");
  });

  test("fails on a refused host, even when act passed, and names the line to add", async () => {
    const root = repo();
    const stops: string[] = [];
    const printed = captureConsole();
    const run = fake(root, ["cdn.example.com", "x.noise.net"], []);
    expect(await main([], root, run, {}, proxy(stops))).toBe(1);
    expect(stops).toEqual(["stopped"]);
    expect(printed.log).toContain("    the proxy refused cdn.example.com");
    expect(printed.log).toContain(refusalLine("cdn.example.com"));
    expect(printed.log.join("\n")).not.toContain("noise.net");
  });
});
