// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The egress firewall lets through what each job's code reaches: conda's channel for the conda
// tools mise installs, and the site's own hosts for the jobs that check the live media, fetch
// citations or load real photos (the deploy's build, and the browser tests from nightly on).
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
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

/** The step that lists a job's own hosts for the firewall. */
const hostsStep = () => readAction(SETUP).steps.find((s) => s.name === "List the job's own hosts");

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

  test("lets OpenTofu's registry through, since every job's setup installs the infra provider", () => {
    expect(readFileSync(".config/mise/tasks/infra/setup", "utf8")).toContain("tofu_offline_init");
    expect(
      allowed()
        .split("\n")
        .map((l) => l.trim()),
    ).toContain("registry.opentofu.org");
  });

  test("lets every host the Playwright browser download reaches through", () => {
    const hosts = new Set(
      allowed()
        .split("\n")
        .map((l) => l.trim()),
    );
    const wanted = [...playwrightHosts(), CHROME_FOR_TESTING];
    expect(wanted.length).toBeGreaterThan(2);
    expect(wanted.filter((host) => !hosts.has(host))).toEqual([]);
  });

  test("lets each site host through when `site` is on", () => {
    const run = hostsStep()?.run ?? "";
    expect(run).toContain('if [ "$SITE" = "true" ]; then');
    for (const host of SITE_HOSTS) expect(run).toContain(` ${host}`);
  });

  test("never hands the firewall a blank entry: the job's own hosts come last, blank lines dropped", () => {
    // The firewall refuses an empty line between hosts, and an unset input expands to one.
    const lines = allowed().split("\n");
    expect(lines.filter((l) => l.includes("${{"))).toEqual(["${{ steps.hosts.outputs.list }}"]);
    expect(lines.at(-1)).toBe("${{ steps.hosts.outputs.list }}");
    expect(hostsStep()?.run).toContain("-e '/^$/d'");
  });

  test("the deploy's build and the nightly browser tests turn `site` on", () => {
    expect(siteInput(".github/workflows/deploy.yml", "build")).toBe(true);
    expect(String(siteInput(".github/workflows/ci.yml", "e2e"))).toBe(
      "${{ inputs.level == 'nightly' || inputs.level == 'weekly' }}",
    );
  });
});

describe("local test servers behind the firewall", { tags: ["smoke"] }, () => {
  // "localhost" can resolve to ::1, which the firewall drops, so a browser's connection to it
  // timed out on the runner. Servers listen on 127.0.0.1, and browsers open that address, or map
  // "localhost" to it when a tool names its own address localhost.

  test("the in-browser unit tests' server listens on 127.0.0.1, and Chromium maps localhost to it", () => {
    const config = readFileSync("vitest.config.ts", "utf8");
    expect(config).toContain('const LOOPBACK = "127.0.0.1";');
    expect(config).toContain("api: { host: LOOPBACK }");
    expect(config).toContain(
      "const LOCALHOST_RULE = `--host-resolver-rules=MAP localhost ${LOOPBACK}`;",
    );
    expect(config).toContain("launchOptions: { args: [LOCALHOST_RULE] }");
  });

  test("the browser tests serve and open the site on 127.0.0.1", () => {
    const config = readFileSync("playwright.config.ts", "utf8");
    expect(config).toContain("baseURL: `http://127.0.0.1:");
    expect(config.match(/--host (\S+)/g)).toEqual(["--host 127.0.0.1", "--host 127.0.0.1"]);
  });

  test("Lighthouse's Chromium maps localhost to 127.0.0.1 and no other host, and CI drops the sandbox", () => {
    const rc = JSON.parse(readFileSync("lighthouserc.json", "utf8")) as {
      ci: { collect: { settings: { chromeFlags: string } } };
    };
    // lhci passes the flags on as one string (an array would be joined with commas), and
    // Lighthouse splits it like a command line, so the rules' spaces are quoted. Every other
    // host fails to resolve at once, so Lighthouse runs offline like the browser tests, the same
    // in CI, act and locally, rather than wait on the firewall for the media host's images.
    expect(rc.ci.collect.settings.chromeFlags).toBe(
      '--host-resolver-rules="MAP localhost 127.0.0.1, MAP * ~NOTFOUND"',
    );
    const task = readFileSync(".config/mise/tasks/web/test", "utf8");
    // A chromeFlags option on lhci's command line replaces the file's flags.
    expect(task).not.toContain("--collect.settings.chromeFlags");
    // GitHub's runner blocks Chrome's sandbox as act's root container does.
    expect(task).toContain('if [ -n "${ACT:-}" ] || [ "${CI:-}" = "true" ]; then');
  });
});
