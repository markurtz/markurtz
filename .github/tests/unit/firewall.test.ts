// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The egress firewall lets through only the hosts in .github/egress-hosts.txt, each with its
// reason. One action starts it, with the groups a job names: the setup action's, or GitHub's
// alone for a job that starts it itself, straight after checkout. Pull request jobs, which hold
// no secrets, only log, and every job that sets up ends with the network report.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { covering, groupHosts, readHosts, RUNNER, UNNEEDED } from "../../scripts/egress.mjs";
import {
  allSteps,
  readAction,
  readWorkflow,
  where,
  workflows,
  type Data,
  type Job,
  type Step,
} from "../helpers/workflows";

const SETUP = ".github/actions/setup/action.yml";
const FIREWALL = ".github/actions/firewall/action.yml";
const BULLFROG = "bullfrogsec/bullfrog@";
const CHECKOUT = "actions/checkout@";
const SETUP_USES = "./.github/actions/setup";
const FIREWALL_USES = "./.github/actions/firewall";
const NETWORK_USES = "./.github/actions/network";

const entries = readHosts();
const listed = new Set(entries.map((e) => e.host));

/** The groups the setup action always lets through (egress.test.ts checks the script agrees). */
const SETUP_GROUPS = ["github", "github-files", "mise", "tools"];

/** The hosts the setup action always lets through, from the list. */
const setupHosts = (): string[] => groupHosts(entries, SETUP_GROUPS);

/** The groups a firewall step names: GitHub's alone unless it says. */
const groupsOf = (step: Step): string[] =>
  String(step.with["groups"] ?? (readAction(FIREWALL).inputs["groups"] as Data)["default"])
    .split(/\s+/)
    .filter(Boolean);

/** Every step in a workflow or the setup action that starts the firewall itself. */
const firewallSteps = (): Step[] =>
  [
    ...workflows().flatMap((w) => w.jobs.flatMap((j) => j.steps)),
    ...readAction(SETUP).steps,
  ].filter((s) => s.uses === FIREWALL_USES);

/** Every setup step in the workflows. */
const setupSteps = (): Step[] =>
  workflows().flatMap((w) => w.jobs.flatMap((j) => j.steps.filter((s) => s.uses === SETUP_USES)));

/** The hosts a setup step's `allow` input names. */
const allowOf = (step: Step): string[] => {
  const allow = String(step.with["allow"] ?? "");
  // An expression (`${{ matrix.block == 'infra' && 'dev.markurtz.com' || '' }}`) names its hosts
  // as quoted strings; any other value lists them one per line.
  if (allow.trim().startsWith("${{"))
    return [...allow.matchAll(/'([^']+)'/g)]
      .map((m) => m[1] as string)
      .filter((h) => h.includes("."));
  return allow
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
};

/** The firewall action's step that lists the job's hosts. */
const hostsStep = () => readAction(FIREWALL).steps.find((s) => s.name === "List the job's hosts");

/**
 * The hosts `playwright install` downloads browsers from, read from the installed Playwright: its
 * download mirrors, and the Chrome for Testing mirror that Chromium comes from.
 */
const playwrightHosts = (): string[] => {
  // playwright-core comes in through the website's @playwright/test and playwright, so resolve
  // it down that chain from the project that depends on it: the root doesn't.
  const core = dirname(
    ["@playwright/test", "playwright", "playwright-core"].reduce(
      (from, pkg) => createRequire(from).resolve(`${pkg}/package.json`),
      resolve("apps/web/package.json"),
    ),
  );
  const bundle = readFileSync(join(core, "lib/coreBundle.js"), "utf8");
  const lists = [...bundle.matchAll(/(?:PLAYWRIGHT_CDN_MIRRORS = |mirrors: )\[([^\]]*)\]/g)];
  return [
    ...new Set(
      lists.flatMap((m) => [...(m[1] ?? "").matchAll(/"https:\/\/([^/"]+)/g)].map((h) => h[1])),
    ),
  ] as string[];
};

/**
 * Where cdn.playwright.dev redirects a Chrome for Testing download. It is only in the redirect, so
 * the Playwright source cannot name it.
 */
const CHROME_FOR_TESTING = "storage.googleapis.com";

/** The setup step's `site` input in a workflow's job, or undefined. */
const siteInput = (file: string, job: string): unknown =>
  workflows()
    .find((w) => w.file === file)
    ?.jobs.find((j) => j.id === job)
    ?.steps.find((s) => s.uses === SETUP_USES)?.with["site"];

/** A job's environment by name, or nothing. */
const environmentOf = (job: Job): string | undefined => {
  const environment = job.data["environment"];
  if (typeof environment === "string") return environment;
  const name = (environment as Data | undefined)?.["name"];
  return typeof name === "string" ? name : undefined;
};

/** The secrets a job reads, by name. */
const secretsOf = (job: Job | undefined): string[] =>
  [...JSON.stringify(job?.data ?? {}).matchAll(/secrets\.([A-Z0-9_]+)/g)].map(
    (m) => m[1] as string,
  );

/** Whether a job runs on a machine of its own, where the firewall can start: not the small runner. */
const onMachine = (job: Job): boolean =>
  job.steps.length > 0 && !/^ubuntu-slim$/.test(String(job.data["runs-on"]));

/**
 * What is wrong with how a job on a machine starts the firewall: it is the first thing after the
 * checkout that brings the action, through the setup action or as a step of its own with five
 * minutes at most, and it always runs.
 */
const startProblems = (job: Job): string[] => {
  const start = job.steps.find((s) => !s.uses?.startsWith(CHECKOUT));
  const at = where(start ?? job);
  if (start?.uses !== SETUP_USES && start?.uses !== FIREWALL_USES)
    return [`${at}: the firewall (or the setup action) comes first after checkout`];
  return [
    ...(job.steps[0]?.uses?.startsWith(CHECKOUT) ? [] : [`${at}: nothing checked the action out`]),
    ...(start.uses === FIREWALL_USES && start.timeoutMinutes !== 5
      ? [`${at}: a firewall start of its own gets timeout-minutes: 5`]
      : []),
    ...(start.uses === FIREWALL_USES && start.if !== undefined
      ? [`${at}: the firewall start has a condition`]
      : []),
    ...(start.uses === FIREWALL_USES && start.continueOnError !== undefined
      ? [`${at}: a failed firewall start may not be passed over`]
      : []),
  ];
};

/** Whether a job's firewall may only log: its `egress` is not always block. */
const logs = (j: Job): boolean =>
  j.steps.some(
    (s) =>
      [SETUP_USES, FIREWALL_USES].includes(s.uses ?? "") &&
      s.with["egress"] !== undefined &&
      s.with["egress"] !== "block",
  );

/** A sample job with these lines under it. */
const sampleJob = (body: string): Job =>
  readWorkflow("sample.yml", `on: push\njobs:\n  a:\n${body}`).jobs[0] as Job;

describe("every job's firewall", { tags: ["smoke"] }, () => {
  const jobs = workflows().flatMap((w) => w.jobs);

  test("starts first after checkout in every job on a machine of its own", () => {
    expect(jobs.filter(onMachine).length).toBeGreaterThan(15);
    expect(jobs.filter(onMachine).flatMap(startProblems)).toEqual([]);
  });

  test("is one action: no workflow and no other action starts a firewall of its own", () => {
    const starts = allSteps().filter((s) => s.uses?.startsWith(BULLFROG));
    expect(starts.map((s) => s.file)).toEqual([FIREWALL, FIREWALL]);
    expect(firewallSteps().length).toBeGreaterThan(5);
  });

  test("a job on the small runner starts none, so it holds no secret and no environment", () => {
    const small = jobs.filter((j) => j.steps.length > 0 && !onMachine(j));
    expect(small.length).toBeGreaterThan(8);
    expect(
      small
        .filter((j) => secretsOf(j).length > 0 || environmentOf(j) !== undefined)
        .map((j) => where(j)),
    ).toEqual([]);
    expect(
      small.flatMap((j) =>
        j.steps.filter((s) => [SETUP_USES, FIREWALL_USES].includes(s.uses ?? "")),
      ),
    ).toEqual([]);
  });

  test("a job that only logs holds no secret and no environment", () => {
    const logging = jobs.filter(logs);
    expect(logging.map((j) => j.id)).toContain("codeql");
    expect(logging.map((j) => j.id)).toContain("released");
    expect(
      logging
        .filter((j) => secretsOf(j).length > 0 || environmentOf(j) !== undefined)
        .map((j) => where(j)),
    ).toEqual([]);
  });

  test("leaves no sudo, except where a browser install adds system packages", () => {
    const steps = jobs.flatMap((j) => j.steps);
    const action = readAction(FIREWALL);
    expect(action.inputs["enable-sudo"]).toMatchObject({ default: "false" });
    expect(readAction(SETUP).inputs["enable-sudo"]).toMatchObject({ default: "false" });
    // Only the setup action passes its caller's choice on; a job that starts the firewall itself
    // never asks for sudo.
    expect(
      firewallSteps()
        .filter((s) => s.with["enable-sudo"] !== undefined)
        .map((s) => [s.file, s.with["enable-sudo"]]),
    ).toEqual([[SETUP, "${{ inputs.enable-sudo }}"]]);
    const granted = steps
      .filter((s) => s.uses === SETUP_USES && s.with["enable-sudo"] !== undefined)
      .map((s) => `${s.file.split("/").pop()} ${s.job}`);
    expect(granted.toSorted()).toEqual(["ci.yml e2e", "ci.yml test", "periodic.yml dev-check"]);
    const asked = (job: string) =>
      steps.find((s) => s.uses === SETUP_USES && s.job === job && s.file.endsWith("/ci.yml"))?.with[
        "enable-sudo"
      ];
    // Named blocks only: a new block with browser tests asks for sudo here on purpose.
    expect(asked("e2e")).toBe(
      "${{ matrix.block == 'web' || matrix.block == 'tests' || matrix.block == 'manage' }}",
    );
    expect(asked("test")).toBe("${{ matrix.block == 'web' }}");
  });
});

describe("startProblems", { tags: ["sanity"] }, () => {
  const checkout = "      - uses: actions/checkout@x\n";
  const firewall = "      - uses: ./.github/actions/firewall\n        timeout-minutes: 5\n";
  const machine = "    runs-on: ubuntu-latest\n    steps:\n";

  test("checkout, then the firewall or the setup action, passes", () => {
    expect(startProblems(sampleJob(`${machine}${checkout}${firewall}      - run: x\n`))).toEqual(
      [],
    );
    expect(
      startProblems(sampleJob(`${machine}${checkout}      - uses: ./.github/actions/setup\n`)),
    ).toEqual([]);
  });

  test("a step before the firewall, no firewall, and no checkout are each named", () => {
    expect(
      startProblems(sampleJob(`${machine}${checkout}      - run: x\n${firewall}`)),
    ).toHaveLength(1);
    expect(startProblems(sampleJob(`${machine}${checkout}      - run: x\n`))).toHaveLength(1);
    expect(startProblems(sampleJob(`${machine}${firewall}`))).toEqual([
      "sample.yml:6: nothing checked the action out",
    ]);
  });

  test("a start with no time limit, a condition, or leave to fail is named", () => {
    const bare = "      - uses: ./.github/actions/firewall\n";
    expect(startProblems(sampleJob(`${machine}${checkout}${bare}`))).toHaveLength(1);
    expect(
      startProblems(sampleJob(`${machine}${checkout}${firewall}        if: \${{ !env.ACT }}\n`)),
    ).toHaveLength(1);
    expect(
      startProblems(sampleJob(`${machine}${checkout}${firewall}        continue-on-error: true\n`)),
    ).toHaveLength(1);
  });

  test("the small runner and a job that calls a workflow are not machines of their own", () => {
    expect(onMachine(sampleJob(`    runs-on: ubuntu-slim\n    steps:\n${checkout}`))).toBe(false);
    expect(onMachine(sampleJob("    uses: ./.github/workflows/ci.yml\n"))).toBe(false);
    expect(onMachine(sampleJob(`    runs-on: ubuntu-24.04\n    steps:\n${checkout}`))).toBe(true);
    expect(onMachine(sampleJob(`    runs-on: \${{ matrix.os }}\n    steps:\n${checkout}`))).toBe(
      true,
    );
  });
});

describe("a job in an environment", { tags: ["smoke"] }, () => {
  /**
   * Environments whose job may keep sudo and read the cache, each with why. Every other one holds
   * a deploy, plan, apply or signing secret, which sudo could read from the runner's memory and a
   * poisoned cache could send away.
   */
  const LOW_VALUE: Readonly<Record<string, string>> = {
    "dev-check": "only the key to a sealed link that stops working in two hours",
  };
  const held = workflows().flatMap((w) =>
    w.jobs
      .filter((job) => environmentOf(job) !== undefined && job.steps.length > 0)
      .map((job) => ({ w, job, environment: environmentOf(job) as string })),
  );

  test("keeps no sudo, and neither restores nor saves a cache", () => {
    expect(held.length).toBeGreaterThan(5);
    const problems = held
      .filter(({ environment }) => !(environment in LOW_VALUE))
      .flatMap(({ w, job }) => {
        const setup = job.steps.find((s) => s.uses === SETUP_USES);
        const mode = job.data["cache-mode"] ?? w.data["cache-mode"];
        return [
          ...(mode === "none" ? [] : ["has no cache-mode: none"]),
          ...(setup && setup.with["cache"] !== "none" ? ["sets up with a cache"] : []),
          ...(setup?.with["enable-sudo"] === undefined ? [] : ["asks to keep sudo"]),
        ].map((problem) => `${where(job)} ${problem}`);
      });
    expect(problems).toEqual([]);
  });

  test("an environment that may keep sudo is named in a job, and holds one low-value secret", () => {
    expect(
      Object.keys(LOW_VALUE).filter((name) => !held.some((h) => h.environment === name)),
    ).toEqual([]);
    const rows = readFileSync(".github/SECRETS.md", "utf8")
      .split("\n")
      .filter((row) => /^\| `[A-Z0-9_]+` \| secret \|/.test(row) && row.includes("`dev-check`"));
    expect(rows.map((row) => /^\| `([A-Z0-9_]+)`/.exec(row)?.[1])).toEqual(["DEV_LINK_KEY"]);
  });

  test("the nightly link is made where the dev secrets are, and opened where the browsers run", () => {
    const jobs = workflows().find((w) => w.file.endsWith("/periodic.yml"))?.jobs ?? [];
    const link = jobs.find((job) => job.id === "dev-link");
    const check = jobs.find((job) => job.id === "dev-check");
    expect(secretsOf(link).toSorted()).toEqual(["CLIENT_SIGNING_SECRET_DEV", "DEV_LINK_KEY"]);
    expect(secretsOf(check)).toEqual(["DEV_LINK_KEY"]);
    expect(check?.needs).toEqual(["dev-link"]);
  });
});

describe("the host list", { tags: ["smoke"] }, () => {
  test("gives every host a reason, and the setup action's groups all exist", () => {
    expect(entries.length).toBeGreaterThan(20);
    expect(entries.filter((e) => e.reason.length < 10).map((e) => e.host)).toEqual([]);
    const groups = new Set(entries.map((e) => e.group));
    for (const group of [...SETUP_GROUPS, "site"]) expect(groups).toContain(group);
  });

  test("has every group a firewall start names", () => {
    const groups = new Set(entries.map((e) => e.group));
    const named = firewallSteps().map((s) => ({ at: where(s), groups: groupsOf(s) }));
    expect(
      named.filter((n) => n.groups.length === 0 || n.groups.some((g) => !groups.has(g))),
    ).toEqual([]);
    expect(groupsOf(readAction(SETUP).steps.find((s) => s.uses === FIREWALL_USES) as Step)).toEqual(
      SETUP_GROUPS,
    );
  });

  test("the firewall gets two tries, the same but for the wait between them", () => {
    const steps = readAction(FIREWALL).steps;
    const [first, second, ...more] = steps.filter((s) => s.uses?.startsWith(BULLFROG));
    expect(more).toEqual([]);
    expect(first).toMatchObject({ id: "firewall", continueOnError: true, if: "${{ !env.ACT }}" });
    expect(second?.if).toBe("${{ !env.ACT && steps.firewall.outcome == 'failure' }}");
    expect(second?.continueOnError).toBeUndefined();
    expect(second?.with).toEqual(first?.with);
    expect(first?.with).toEqual({
      "enable-sudo": "${{ inputs.enable-sudo }}",
      "egress-policy": "${{ inputs.egress }}",
      "dns-policy": "${{ inputs.egress == 'block' && 'allowed-domains-only' || 'any' }}",
      "allowed-domains": "${{ steps.hosts.outputs.list }}",
    });
    const wait = steps[steps.indexOf(first as Step) + 1];
    expect(wait).toMatchObject({
      run: "sleep 15",
      if: "${{ steps.firewall.outcome == 'failure' }}",
    });
    expect(steps.indexOf(second as Step)).toBe(steps.indexOf(first as Step) + 2);
  });

  test("reads the hosts in an `allow` that is an expression", () => {
    const step = { with: { allow: "${{ matrix.block == 'infra' && 'dev.markurtz.com' || '' }}" } };
    expect(allowOf(step as unknown as Step)).toEqual(["dev.markurtz.com"]);
  });

  test("holds every host a setup step's `allow` input names", () => {
    for (const step of setupSteps()) {
      const missing = allowOf(step).filter((h) => !listed.has(h));
      expect(missing, `${step.file}:${step.line}`).toEqual([]);
    }
  });

  test("lists no host that nothing lets through", () => {
    const used = new Set([
      ...setupHosts(),
      ...groupHosts(entries, ["site"]),
      ...groupHosts(entries, firewallSteps().flatMap(groupsOf)),
      ...setupSteps().flatMap(allowOf),
    ]);
    const stale = entries
      .filter((e) => e.group !== UNNEEDED && e.group !== RUNNER && !used.has(e.host))
      .map((e) => e.host);
    expect(stale).toEqual([]);
  });
});

describe("the egress firewall", { tags: ["smoke"] }, () => {
  test("lets through only the list's hosts for the job", () => {
    // egress.mjs job writes the hosts and mode where the network report reads them back.
    const step = hostsStep();
    expect(step?.run).toContain(
      'node .github/scripts/egress.mjs job "$RUNNER_TEMP/egress" "$EGRESS" "$SITE" "$ALLOW" "${groups[@]}"',
    );
    expect(step?.env).toEqual({
      GROUPS_ALLOWED: "${{ inputs.groups }}",
      SITE: "${{ inputs.site }}",
      ALLOW: "${{ inputs.allow }}",
      EGRESS: "${{ inputs.egress }}",
    });
    expect(step?.index).toBe(0);
    expect(readAction(SETUP).steps[0]).toMatchObject({
      uses: FIREWALL_USES,
      with: {
        groups: SETUP_GROUPS.join(" "),
        site: "${{ inputs.site }}",
        allow: "${{ inputs.allow }}",
        egress: "${{ inputs.egress }}",
        "enable-sudo": "${{ inputs.enable-sudo }}",
      },
    });
  });

  test("lets conda's channel through when mise installs a conda tool", () => {
    expect(readFileSync("tools/manage/.mise/config.toml", "utf8")).toMatch(/"conda:/);
    expect(covering("conda.anaconda.org", setupHosts())).toBeDefined();
  });

  test("lets OpenTofu's registry through, since an infra job's setup installs the provider", () => {
    expect(readFileSync("infra/.mise/tasks/setup", "utf8")).toContain("tofu_offline_init");
    expect(covering("registry.opentofu.org", setupHosts())).toBeDefined();
  });

  test("lets every host the Playwright browser download reaches through", () => {
    const wanted = [...playwrightHosts(), CHROME_FOR_TESTING];
    expect(wanted.length).toBeGreaterThan(2);
    expect(wanted.filter((host) => !covering(host, setupHosts()))).toEqual([]);
  });

  test("the Workers deploy, the site's build and the nightly browser tests turn `site` on", () => {
    expect(siteInput(".github/workflows/workers.yml", "deploy")).toBe(true);
    expect(String(siteInput(".github/workflows/ci.yml", "build"))).toContain("'web'");
    const e2e = String(siteInput(".github/workflows/ci.yml", "e2e"));
    for (const level of ["nightly", "weekly"]) expect(e2e).toContain(`level == '${level}'`);
  });

  test("only logs in pull requests' CI jobs, which hold no secrets; the infra plan still blocks", () => {
    const ci = workflows().find((w) => w.file === ".github/workflows/ci.yml");
    const pr = workflows().find((w) => w.file === ".github/workflows/pr.yml");
    expect(ci?.text).not.toMatch(/secrets\./);
    expect(ci?.text).toContain(
      "EGRESS: ${{ inputs.level == 'weekly' && 'audit' || inputs.egress }}",
    );
    const setups = ci?.jobs.flatMap((j) => j.steps).filter((s) => s.uses === SETUP_USES) ?? [];
    expect(setups.length).toBeGreaterThan(5);
    expect(
      setups.filter((s) => s.with["egress"] !== "${{ env.EGRESS }}").map((s) => s.line),
    ).toEqual([]);
    expect(pr?.jobs.find((j) => j.id === "ci")?.with["egress"]).toBe("audit");
    const plan = pr?.jobs.find((j) => j.id === "infra-plan");
    expect(plan?.steps.find((s) => s.uses === SETUP_USES)?.with["egress"]).toBeUndefined();
    // Every other caller of ci.yml blocks.
    const callers = workflows().flatMap((w) =>
      w.jobs
        .filter((j) => j.uses === "./.github/workflows/ci.yml" && w.file !== pr?.file)
        .map((j) => ({ at: `${w.file} ${j.id}`, egress: j.with["egress"] })),
    );
    expect(callers.length).toBeGreaterThan(1);
    expect(callers.filter((c) => c.egress !== undefined)).toEqual([]);
  });
});

describe("the network report", { tags: ["smoke"] }, () => {
  test("ends every job that sets up, whatever happened before it", () => {
    const problems = workflows().flatMap((w) =>
      w.jobs.flatMap((j) => {
        const setup = j.steps.find((s) => s.uses === SETUP_USES);
        const last = j.steps.at(-1);
        if (!setup) return [];
        // A setup that runs only on a condition gets a report on the same condition.
        const cond = setup.if?.replace(/^\$\{\{ | \}\}$/g, "");
        const want = `\${{ always()${cond ? ` && ${cond}` : ""} }}`;
        const ok =
          last?.uses === NETWORK_USES &&
          last.if === want &&
          last.with["status"] === "${{ job.status }}";
        return ok ? [] : [`${w.file} ${j.id}`];
      }),
    );
    expect(problems).toEqual([]);
  });

  test("goes from every ci.yml job to its Network job, which waits for them all", () => {
    const ci = workflows().find((w) => w.file === ".github/workflows/ci.yml");
    const network = ci?.jobs.find((j) => j.id === "network");
    const reporting = ci?.jobs.filter((j) => j.steps.some((s) => s.uses === NETWORK_USES)) ?? [];
    expect(network?.needs.toSorted()).toEqual(reporting.map((j) => j.id).toSorted());
    // Weekly checks external links on any host, so failing on an unlisted one would fail it always.
    expect(network?.if).toBe("${{ !cancelled() && inputs.level != 'weekly' }}");
    // Its result counts like a stage's: the last gate needs it.
    expect(ci?.jobs.find((j) => j.id === "stage-e2e")?.needs).toContain("network");
    const names = reporting.map((j) => String(j.steps.at(-1)?.with["upload"]));
    expect(names.filter((n, i) => !n.startsWith(`network-${reporting[i]?.id}`))).toEqual([]);
    expect(network?.steps.at(-1)?.run).toContain("network.mjs check");
  });
});

describe("local test servers behind the firewall", { tags: ["smoke"] }, () => {
  // "localhost" can resolve to ::1, which the firewall drops, so a browser's connection to it
  // timed out on the runner. Servers listen on 127.0.0.1, and browsers open that address, or map
  // "localhost" to it when a tool names its own address localhost.

  test("the in-browser unit tests' server listens on 127.0.0.1, and Chromium maps localhost to it", () => {
    const config = readFileSync("apps/web/vitest.config.ts", "utf8");
    // The address and the rule, whatever the config calls them.
    expect(config).toMatch(/"127\.0\.0\.1"/);
    expect(config).not.toMatch(/host: "localhost"/);
    expect(config).toMatch(/api: \{ host: /);
    expect(config).toMatch(/--host-resolver-rules=MAP localhost /);
    expect(config).toMatch(/launchOptions: \{ args: \[/);
  });

  test("the browser tests serve and open the site on 127.0.0.1", () => {
    const config = readFileSync("apps/web/playwright.config.ts", "utf8");
    expect(config).toContain("baseURL: `http://127.0.0.1:");
    expect(config.match(/--host (\S+)/g)).toEqual(["--host 127.0.0.1"]);
    // The dev server starts only for the test that needs it.
    const helpers = readFileSync("apps/web/tests/helpers/e2e.ts", "utf8");
    expect(helpers).toContain('"--host", "127.0.0.1"');
  });

  test("Lighthouse's Chromium maps localhost to 127.0.0.1 and no other host, and CI drops the sandbox", () => {
    const rc = JSON.parse(readFileSync("apps/web/lighthouserc.json", "utf8")) as {
      ci: { collect: { settings: { chromeFlags: string } } };
    };
    // lhci passes the flags on as one string (an array would be joined with commas), and
    // Lighthouse splits it like a command line, so the rules' spaces are quoted. Every other
    // host fails to resolve at once, so Lighthouse runs offline like the browser tests, the same
    // in CI, act and locally, rather than wait on the firewall for the media host's images.
    expect(rc.ci.collect.settings.chromeFlags).toBe(
      '--host-resolver-rules="MAP localhost 127.0.0.1, MAP * ~NOTFOUND"',
    );
    const task = readFileSync("apps/web/.mise/tasks/test", "utf8");
    // A chromeFlags option on lhci's command line replaces the file's flags.
    expect(task).not.toContain("--collect.settings.chromeFlags");
    // GitHub's runner blocks Chrome's sandbox as act's root container does.
    expect(task).toContain('if [ -n "${ACT:-}" ] || [ "${CI:-}" = "true" ]; then');
  });
});
