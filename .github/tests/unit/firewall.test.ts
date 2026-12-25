// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The egress firewall lets through only the hosts in .github/egress-hosts.txt, each with its
// reason: the setup action reads its groups from the file, and the firewall steps that run before
// a checkout list theirs inline, which these tests keep in the file. Pull request jobs, which hold
// no secrets, only log, and every job that sets up ends with the network report.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  covering,
  groupHosts,
  readHosts,
  SETUP_GROUPS,
  RUNNER,
  UNNEEDED,
} from "../../scripts/egress.mjs";
import { readAction, where, workflows, type Data, type Job, type Step } from "../helpers/workflows";

const SETUP = ".github/actions/setup/action.yml";
const BULLFROG = "bullfrogsec/bullfrog@";
const SETUP_USES = "./.github/actions/setup";
const NETWORK_USES = "./.github/actions/network";

const entries = readHosts();
const listed = new Set(entries.map((e) => e.host));

/** The hosts the setup action always lets through, from the list. */
const setupHosts = (): string[] => groupHosts(entries, SETUP_GROUPS);

/** Every firewall step in the workflows, with its inline hosts. */
const inlineSteps = (): { step: Step; hosts: string[] }[] =>
  workflows().flatMap((w) =>
    w.jobs.flatMap((j) =>
      j.steps
        .filter((s) => s.uses?.startsWith(BULLFROG))
        .map((step) => ({
          step,
          hosts: String(step.with["allowed-domains"] ?? "")
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
        })),
    ),
  );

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

/** The setup action's step that lists the job's hosts. */
const hostsStep = () => readAction(SETUP).steps.find((s) => s.name === "List the job's hosts");

/**
 * The hosts `playwright install` downloads browsers from, read from the installed Playwright: its
 * download mirrors, and the Chrome for Testing mirror that Chromium comes from.
 */
const playwrightHosts = (): string[] => {
  // playwright-core comes in through @playwright/test and playwright, so resolve it down that chain.
  const core = dirname(
    ["@playwright/test", "playwright", "playwright-core"].reduce(
      (from, pkg) => createRequire(from).resolve(`${pkg}/package.json`),
      import.meta.filename,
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

describe("every job's firewall", { tags: ["smoke"] }, () => {
  /** ubuntu-latest jobs that start none, each with why: they run no code from the change. */
  const EXEMPT = ["ci.yml network"];

  test("starts in every ubuntu-latest job, through the setup action or a step of its own", () => {
    const bare = workflows()
      .flatMap((w) => w.jobs)
      .filter((j) => j.data["runs-on"] === "ubuntu-latest")
      .filter((j) => !j.steps.some((s) => s.uses === SETUP_USES || s.uses?.startsWith(BULLFROG)))
      .map((j) => `${j.file.split("/").pop()} ${j.id}`);
    expect(bare).toEqual(EXEMPT);
  });

  test("leaves no sudo, except where a browser install adds system packages", () => {
    const steps = workflows().flatMap((w) => w.jobs.flatMap((j) => j.steps));
    const inline = steps.filter((s) => s.uses?.startsWith(BULLFROG));
    expect(inline.filter((s) => s.with["enable-sudo"] !== false).map(where)).toEqual([]);
    const action = readFileSync(SETUP, "utf8");
    expect(action).toMatch(
      /enable-sudo:\n\s+description: [^\n]+\n\s+required: false\n\s+default: "false"/,
    );
    expect(action.match(/enable-sudo: \$\{\{ inputs\.enable-sudo \}\}/g)).toHaveLength(2);
    const granted = steps
      .filter((s) => s.uses === SETUP_USES && s.with["enable-sudo"] !== undefined)
      .map((s) => `${s.file.split("/").pop()} ${s.job}`);
    expect(granted.toSorted()).toEqual(["ci.yml e2e", "ci.yml test", "periodic.yml dev-check"]);
    const e2e = steps.find((s) => s.uses === SETUP_USES && s.job === "e2e");
    // Named blocks only: a new block with browser tests asks for sudo here on purpose.
    expect(e2e?.with["enable-sudo"]).toBe(
      "${{ matrix.block == 'web' || matrix.block == 'tests' || matrix.block == 'manage' }}",
    );
  });
});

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

  test("holds every host a firewall step in a workflow lets through", () => {
    const steps = inlineSteps();
    // Two (a try and a second try) before each checkout that runs no setup: main (2),
    // maintenance, pr-report, periodic, security (3), release (5) and workers.
    expect(steps.length).toBe(28);
    for (const { step, hosts } of steps) {
      const missing = hosts.filter((h) => !listed.has(h));
      expect(missing, `${step.file}:${step.line}`).toEqual([]);
    }
  });

  test("gives a firewall start in a workflow 2 minutes, then one more try", () => {
    // A start that hung once held a CodeQL job until its 30-minute limit, before checkout.
    const jobs = workflows().flatMap((w) => w.jobs);
    const starts = jobs.flatMap((j) => j.steps.filter((s) => s.uses?.startsWith(BULLFROG)));
    expect(starts.filter((s) => s.timeoutMinutes !== 2).map(where)).toEqual([]);
    const retry = " && steps.firewall.outcome == 'failure'";
    const wrong = jobs.flatMap((job) => {
      const [first, second, ...more] = job.steps.filter((s) => s.uses?.startsWith(BULLFROG));
      if (!first) return [];
      const fine =
        more.length === 0 &&
        first.id === "firewall" &&
        first.continueOnError === true &&
        second?.if === first.if?.replace(/ \}\}$/, `${retry} }}`) &&
        JSON.stringify(second?.with) === JSON.stringify(first.with);
      return fine ? [] : [where(first)];
    });
    expect(wrong).toEqual([]);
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
      ...inlineSteps().flatMap((s) => s.hosts),
      ...setupSteps().flatMap(allowOf),
    ]);
    const stale = entries
      .filter((e) => e.group !== UNNEEDED && e.group !== RUNNER && !used.has(e.host))
      .map((e) => e.host);
    expect(stale).toEqual([]);
  });
});

describe("the egress firewall", { tags: ["smoke"] }, () => {
  test("in the setup action lets through only the list's hosts for the job", () => {
    const firewall = readAction(SETUP).steps.find((s) => s.uses?.startsWith(BULLFROG));
    expect(String(firewall?.with["allowed-domains"]).trim()).toBe(
      "${{ steps.hosts.outputs.list }}",
    );
    // egress.mjs job writes the hosts and mode where the network report reads them back.
    const step = hostsStep();
    expect(step?.run).toContain(
      'node .github/scripts/egress.mjs job "$RUNNER_TEMP/egress" "$EGRESS" "$SITE" "$ALLOW"',
    );
    expect(step?.env).toEqual({
      SITE: "${{ inputs.site }}",
      ALLOW: "${{ inputs.allow }}",
      EGRESS: "${{ inputs.egress }}",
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
    expect(String(siteInput(".github/workflows/ci.yml", "build"))).toBe(
      "${{ matrix.block == 'web' }}",
    );
    expect(String(siteInput(".github/workflows/ci.yml", "e2e"))).toBe(
      "${{ needs.changes.outputs.level == 'nightly' || needs.changes.outputs.level == 'weekly' }}",
    );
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
    expect(config).toContain('const LOOPBACK = "127.0.0.1";');
    expect(config).toContain("api: { host: LOOPBACK }");
    expect(config).toContain(
      "const LOCALHOST_RULE = `--host-resolver-rules=MAP localhost ${LOOPBACK}`;",
    );
    expect(config).toContain("launchOptions: { args: [LOCALHOST_RULE] }");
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
