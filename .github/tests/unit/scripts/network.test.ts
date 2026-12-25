// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Network check: which hosts a job reached outside its allowed list, from the egress
// firewall's log, and the merged check that fails a PR when main's firewall would block one.
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { main, USAGE } from "../../../scripts/network.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { inDir, readIn, tempDir } from "@markurtz/testing/fs";

/** A small host list, with an [unneeded] group. */
const LIST = `[github]
github.com    Checkout
*.actions.githubusercontent.com Actions
[site]
markurtz.com  The site
[cloudflare]
api.cloudflare.com The API
[unneeded]
*.telemetry.example.com Nobody needs it
`;
/** What the report says when the job has no firewall log. */
const NO_LOG = "No firewall log: the firewall didn't run in this job (act, or a job without it).";

/** One firewall log line. */
const entry = (domain: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    timestamp: "1700000000",
    decision: "blocked",
    protocol: "DNS",
    domain,
    dstIP: "1.2.3.4",
    dstPort: "53",
    reason: "",
    processName: "curl",
    executablePath: "/usr/bin/curl",
    commandLine: "curl x",
    ...extra,
  });

const LOG = [
  entry("github.com", { decision: "allowed" }),
  entry("results.actions.githubusercontent.com."),
  entry("Evil.Example.com.", { processName: "node" }),
  entry("evil.example.com", { decision: "allowed" }),
  entry("a.telemetry.example.com"),
  entry("markurtz.com", { processName: "" }),
  entry("unknown"),
  entry("10.0.0.1"),
  entry("::1"),
  "not json",
  "null",
  "",
].join("\n");

/** A report as `report` writes it. */
const host = (name: string, known: string | null = null, processes = ["curl"]) => ({
  host: name,
  processes,
  known,
});

/** An egress folder and log for `report`, and the paths and summary file around them. */
const job = (files: Record<string, string>) => {
  const root = tempDir(files);
  const env = { GITHUB_STEP_SUMMARY: join(root, "summary.md") };
  const args = (status: string, log = "connections.log") => [
    "report",
    "--dir",
    join(root, "egress"),
    "--log",
    join(root, log),
    "--job",
    "Test (web)",
    "--status",
    status,
    "--out",
    join(root, "out"),
  ];
  return {
    root,
    env,
    args,
    json: () => JSON.parse(readIn(root, "out/network.json")) as Record<string, unknown>,
  };
};

/** What `report` makes of one job: its exit code, network.json, annotations and summary. */
const reported = ({
  log = "",
  allowed,
  mode,
  installFailed = false,
  status = "success",
  list = LIST,
}: {
  log?: string;
  allowed?: string;
  mode?: string;
  installFailed?: boolean;
  status?: string;
  list?: string;
} = {}) => {
  const { args, env, json, root } = job({
    ".github/egress-hosts.txt": list,
    "connections.log": log,
    ...(allowed === undefined ? {} : { "egress/allowed": allowed }),
    ...(mode === undefined ? {} : { "egress/mode": `${mode}\n` }),
    ...(installFailed ? { "egress/install-failed": "" } : {}),
  });
  inDir(root);
  const printed = captureConsole();
  const code = main(args(status), env);
  return {
    code,
    json: json() as { mode: string; installFailed: boolean; hosts: ReturnType<typeof host>[] },
    // The summary is printed too, first and as one entry; the annotations follow it.
    lines: printed.log.slice(1),
    summary: readIn(root, "summary.md"),
  };
};

/** A log of one line for each host, by the same process. */
const reached = (...domains: string[]): string => domains.map((d) => entry(d)).join("\n");

/** The host list with GitHub's runner services in it. */
const WITH_RUNNER = `${LIST}[runner]\n*.github.com Runner services\n`;

describe("the log", { tags: ["sanity"] }, () => {
  test("a host is lower-cased without its trailing dot, and unknown and IPs are skipped", () => {
    const log = [
      entry("Api.GitHub.com."),
      entry("unknown"),
      entry("192.168.0.1"),
      entry("2001:db8::1"),
      JSON.stringify({ processName: "curl" }),
    ].join("\n");
    expect(reported({ log }).json.hosts.map((h) => h.host)).toEqual(["api.github.com"]);
  });

  test("malformed lines are skipped, and each connection names its process", () => {
    const log = [
      entry("a.com"),
      entry("b.com", { processName: "", executablePath: "/opt/bin/tool" }),
      JSON.stringify({ domain: "c.com" }),
      "{",
      "3",
    ].join("\n");
    expect(reported({ log }).json.hosts).toEqual([
      host("a.com"),
      host("b.com", null, ["tool"]),
      host("c.com", null, ["unknown process"]),
    ]);
  });
});

describe("the job's egress folder", { tags: ["sanity"] }, () => {
  test("gives the allowed list, mode and install failure", () => {
    const run = reported({
      allowed: "GitHub.com\n# note\n\n*.actions.githubusercontent.com\n",
      mode: "audit",
      installFailed: true,
      log: reached("github.com", "results.actions.githubusercontent.com", "x.com"),
    });
    expect(run.json).toMatchObject({ mode: "audit", installFailed: true, hosts: [host("x.com")] });
    expect(run.summary).not.toContain("The setup action didn't run");
  });

  test("a missing folder is block mode with nothing allowed", () => {
    const run = reported({ log: reached("github.com") });
    expect(run.json).toMatchObject({
      mode: "block",
      installFailed: false,
      hosts: [host("github.com", "github")],
    });
    expect(run.summary).toContain("The setup action didn't run");
  });
});

describe("the unlisted hosts", { tags: ["sanity"] }, () => {
  test("keeps hosts outside the allowed list and [unneeded], sorted, with their group", () => {
    const run = reported({ log: LOG, allowed: "github.com\n*.actions.githubusercontent.com\n" });
    expect(run.json.hosts).toEqual([
      host("evil.example.com", null, ["curl", "node"]),
      host("markurtz.com", "site"),
    ]);
  });

  test("names [runner] for a GitHub runner host, though it is a subdomain of an allowed name", () => {
    const run = reported({
      list: "[github]\napi.github.com The API\n[runner]\n*.github.com Runner services\n",
      allowed: "github.com\n",
      log: reached("api.github.com", "actions-proxy.github.com"),
    });
    expect(run.json.hosts.map((h) => [h.host, h.known])).toEqual([
      ["actions-proxy.github.com", "runner"],
      ["api.github.com", "github"],
    ]);
  });

  test("keeps at most five processes", () => {
    const log = ["a", "b", "c", "d", "e", "f"]
      .map((processName) => entry("x.com", { processName }))
      .join("\n");
    expect(reported({ log, allowed: "" }).json.hosts[0]?.processes).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });
});

describe("annotations and summary", { tags: ["sanity"] }, () => {
  test("the advice names the setup input for a listed host, else the line to add", () => {
    const { summary } = reported({
      allowed: "",
      log: reached("markurtz.com", "api.cloudflare.com", "x.com"),
    });
    expect(summary).toContain(
      "- `markurtz.com` (curl): it is in [site]: set the setup action's `site: true`",
    );
    expect(summary).toMatch(/- `api\.cloudflare\.com` \(curl\): .*`allow` input/);
    expect(summary).toMatch(
      /- `x\.com` \(curl\): add this line to \.github\/egress-hosts\.txt: x\.com /,
    );
  });

  test("a blocked host is a network failure", () => {
    const { lines } = reported({
      status: "failure",
      allowed: "",
      log: [
        entry("x.com"),
        entry("markurtz.com", { processName: "node" }),
        entry("markurtz.com"),
      ].join("\n"),
    });
    expect(lines).toEqual([
      "::error title=Network failure::The firewall blocked markurtz.com (curl, node). If the job needs it, it is in [site]: set the setup action's `site: true`",
      expect.stringMatching(
        /^::error title=Network failure::The firewall blocked x\.com \(curl\)\. If the job needs it, add this line to \.github\/egress-hosts\.txt: x\.com +<why/,
      ),
    ]);
  });

  test("a failed install with nothing blocked is a network failure", () => {
    expect(reported({ status: "failure", allowed: "", installFailed: true }).lines).toEqual([
      "::error title=Network failure::The tool install failed after every retry, and the firewall blocked nothing: a download host failed. Rerun the job.",
    ]);
  });

  test("any other failure is a code failure", () => {
    expect(reported({ status: "failure", allowed: "" }).lines).toEqual([
      expect.stringMatching(/^::notice title=Code failure::The firewall blocked nothing/),
    ]);
  });

  test("GitHub's runner hosts, blocked on every job, never make a failure the network's", () => {
    const runner = { list: WITH_RUNNER, allowed: "", log: reached("glb-1a2b.github.com") };
    expect(reported({ ...runner, status: "failure" }).lines).toEqual([
      expect.stringMatching(/^::notice title=Code failure::/),
    ]);
    expect(reported({ ...runner, status: "failure", installFailed: true }).lines).toEqual([
      expect.stringMatching(/^::error title=Network failure::The tool install failed/),
    ]);
  });

  test("audit mode warns about each unlisted host, whatever the status", () => {
    const { lines } = reported({
      mode: "audit",
      status: "failure",
      log: reached("x.com", "api.cloudflare.com"),
    });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^::notice title=Code failure::/);
    expect(lines[1]).toBe(
      "::warning title=Unlisted host::api.cloudflare.com (curl): main's firewall would block it. It is in [cloudflare]: add it to the setup action's `allow` input",
    );
    expect(lines[2]).toMatch(
      /^::warning title=Unlisted host::x\.com \(curl\): main's firewall would block it\. Add this line to \.github\/egress-hosts\.txt: /,
    );
    // A job that passed in block mode says nothing about a host it was refused.
    expect(reported({ allowed: "", log: reached("x.com") }).lines).toEqual([]);
  });

  test("the summary gives the mode and each host's fix", () => {
    const audit = reported({ mode: "audit", installFailed: true, log: reached("x.com") }).summary;
    expect(audit).toContain("### Network");
    expect(audit).toContain("firewall mode `audit` (logs only");
    expect(audit).toContain("The tool install failed");
    expect(audit).toMatch(/- `x\.com` \(curl\): add this line/);
    expect(reported({ log: reached("x.com") }).summary).toContain("The setup action didn't run");
    const clean = reported({ allowed: "github.com\n", log: reached("github.com") }).summary;
    expect(clean).toContain("firewall mode `block`.");
    expect(clean).toContain("Every host this job reached is in its allowed list.");
    expect(clean).not.toContain("setup action didn't run");
  });
});

/** What `check` makes of these jobs' reports: its exit code, annotations and summary. */
const checked = (reports: object[]) => {
  const dir = tempDir(
    Object.fromEntries(reports.map((r, at) => [`${at}/network.json`, JSON.stringify(r)])),
  );
  const printed = captureConsole();
  const code = main(["check", "--dir", dir], { GITHUB_STEP_SUMMARY: join(dir, "summary.md") });
  return { code, lines: printed.log.slice(1), summary: readIn(dir, "summary.md") };
};

describe("merging", { tags: ["sanity"] }, () => {
  const ok = { status: "success", installFailed: false };
  const reports = [
    {
      ...ok,
      job: "B",
      mode: "audit",
      hosts: [host("x.com", null, ["node"]), host("markurtz.com", "site")],
    },
    { ...ok, job: "A", mode: "block", hosts: [host("x.com")] },
    { ...ok, job: "C", mode: "block" },
    { ...ok, job: "D", mode: "block", hosts: [{ host: "y.com" }] },
  ];

  test("merges each host's jobs, processes, modes and group, with lines to paste and advice", () => {
    const { code, lines, summary } = checked(reports);
    expect(summary).toContain("| `markurtz.com` | B | curl | audit |");
    expect(summary).toContain("| `x.com` | A, B | curl, node | audit, block |");
    expect(summary).toMatch(/\| `y\.com` \| D \| +\| block \|/);
    expect(summary).toMatch(/```text\nx\.com +<why[^\n]*\ny\.com +<why[^\n]*\n```/);
    expect(summary).toContain("- `markurtz.com` (B): it is in [site]");
    // Errors only for the hosts an audit job reached.
    expect(lines).toEqual([
      "::error title=Network::markurtz.com (curl), reached by B: main's firewall would block it. It is in [site]: set the setup action's `site: true`",
      expect.stringMatching(/^::error title=Network::x\.com \(curl, node\), reached by A, B: /),
    ]);
    expect(code).toBe(1);
  });

  test("table cells escape pipes; no new hosts means no lines to paste", () => {
    const { summary } = checked([
      { ...ok, job: "A|B", mode: "block", hosts: [host("markurtz.com", "site")] },
    ]);
    expect(summary).toContain("| A\\|B |");
    expect(summary).not.toContain("```");
    expect(checked([{ ...ok, job: "A", mode: "block", hosts: [] }]).summary).toContain(
      "Every job reached only listed hosts.",
    );
  });

  test("an annotation escapes %, CR and LF in what it names", () => {
    const { lines } = checked([{ ...ok, job: "A", mode: "audit", hosts: [host("100%\r\nnext")] }]);
    expect(lines.at(-1)).toMatch(
      /^::error title=Network::100%25%0D%0Anext \(curl\), reached by A: /,
    );
  });
});

describe("main report", { tags: ["sanity"] }, () => {
  test("writes network.json, the summary and the annotations", () => {
    const printed = captureConsole();
    const { args, env, json, root } = job({
      "egress/allowed": "github.com\n",
      "egress/mode": "audit\n",
      "connections.log": `${entry("github.com")}\n${entry("evil.example.com")}\n`,
    });
    expect(main(args("success"), env)).toBe(0);
    expect(json()).toEqual({
      job: "Test (web)",
      mode: "audit",
      status: "success",
      installFailed: false,
      hosts: [
        {
          host: "evil.example.com",
          processes: ["curl"],
          known: null,
        },
      ],
    });
    expect(readIn(root, "summary.md")).toContain("- `evil.example.com` (curl): add this line");
    expect(printed.log.at(-1)).toMatch(/^::warning title=Unlisted host::evil\.example\.com/);
  });

  test("with no log it says so and writes no hosts", () => {
    const printed = captureConsole();
    const { args, env, json, root } = job({});
    expect(main(args("failure", "missing.log"), env)).toBe(0);
    expect(json()).toMatchObject({ mode: "block", status: "failure", hosts: [] });
    expect(readIn(root, "summary.md")).toContain(NO_LOG);
    expect(printed.log).toEqual([NO_LOG]);
  });

  test("works without a summary file or a readable host list", () => {
    const printed = captureConsole();
    const { args, json } = job({ "connections.log": entry("markurtz.com") });
    inDir(tempDir());
    expect(main(args("failure"), {})).toBe(0);
    expect(json()).toMatchObject({ hosts: [{ host: "markurtz.com", known: null }] });
    expect(printed.log.join("\n")).toContain("The setup action didn't run");
    expect(printed.log.at(-1)).toMatch(/^::error title=Network failure::The firewall blocked/);
    // The unreadable list is said, since every host it lists now reads as new.
    expect(printed.log[0]).toMatch(
      /^::warning title=Network::Can't read \.github\/egress-hosts\.txt, so a host it already lists is reported as new: /,
    );
  });

  test("a report it can't write warns, and never fails the job", () => {
    const printed = captureConsole();
    const { args } = job({ "connections.log": entry("markurtz.com") });
    // Where the report should go is a file, so its folder can't be made.
    const taken = join(tempDir({ "a-file": "" }), "a-file");
    const given = args("success");
    const blocked = [...given.slice(0, given.indexOf("--out") + 1), taken];
    expect(blocked.at(-2)).toBe("--out");
    expect(main(blocked, {})).toBe(0);
    expect(
      printed.log.some((line) => line.startsWith("::warning title=Network::Can't write")),
    ).toBe(true);
  });

  test("reads this repo's host list by default", () => {
    captureConsole();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    const { args, json } = job({ "connections.log": entry("markurtz.com") });
    main(args("success"));
    expect(json()).toMatchObject({ hosts: [{ host: "markurtz.com", known: "site" }] });
  });
});

/** A network.json for `check`. */
const report = (mode: string, hosts: unknown[]) =>
  JSON.stringify({ job: `job-${mode}`, mode, status: "success", installFailed: false, hosts });

describe("main check", { tags: ["sanity"] }, () => {
  test("fails when an audit job reached an unlisted host", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "a/network.json": report("audit", [host("x.com")]),
      "b/c/network.json": report("block", []),
      "b/other.json": "{}",
      "bad/network.json": "{",
      "null/network.json": "null",
    });
    const env = { GITHUB_STEP_SUMMARY: join(dir, "summary.md") };
    expect(main(["check", "--dir", dir], env)).toBe(1);
    expect(readIn(dir, "summary.md")).toContain("| `x.com` | job-audit | curl | audit |");
    expect(printed.log.at(-1)).toMatch(/^::error title=Network::x\.com/);
    expect(
      printed.error.map((line) => /^Skipping .*?(\w+)\/network\.json/.exec(line)?.[1]),
    ).toEqual(["bad", "null"]);
  });

  test("passes when only block jobs reached unlisted hosts, or none did", () => {
    const printed = captureConsole();
    const dir = tempDir({ "a/network.json": report("block", [host("x.com")]) });
    expect(main(["check", "--dir", dir], {})).toBe(0);
    const clean = tempDir({ "network.json": report("audit", []) });
    expect(main(["check", "--dir", clean], {})).toBe(0);
    expect(printed.log.join("\n")).toContain("Every job reached only listed hosts.");
  });

  test("warns, and passes, when an audit job reached only GitHub's runner hosts", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "a/network.json": report("audit", [host("glb-1a2b.github.com", "runner")]),
    });
    expect(main(["check", "--dir", dir], {})).toBe(0);
    expect(printed.log.at(-1)).toMatch(
      /^::warning title=Network::glb-1a2b\.github\.com \(curl\), reached by job-audit: .*\[runner\]/,
    );
    expect(printed.log.join("\n")).not.toContain("```text");
  });

  test("still fails on another unlisted host beside a runner host", () => {
    captureConsole();
    const dir = tempDir({
      "a/network.json": report("audit", [host("glb-1a2b.github.com", "runner"), host("x.com")]),
    });
    expect(main(["check", "--dir", dir], {})).toBe(1);
  });

  test("no reports at all is said and passes", () => {
    const printed = captureConsole();
    const dir = tempDir();
    expect(
      main(["check", "--dir", join(dir, "none")], { GITHUB_STEP_SUMMARY: join(dir, "s.md") }),
    ).toBe(0);
    expect(printed.log[0]).toContain("No network reports under");
    expect(readIn(dir, "s.md")).toContain("### Network check");
  });
});

describe("the command line", { tags: ["sanity"] }, () => {
  test.each([
    [[]],
    [["nope"]],
    [["toString"]],
    [["check"]],
    [["check", "--dir", "x", "--bad", "y"]],
    [["report", "--dir", "x"]],
  ])("bad usage %j exits 2", (argv) => {
    const printed = captureConsole();
    expect(main(argv, {})).toBe(2);
    expect(printed.error[0]).toContain(USAGE);
  });

  test("runs its command line when node runs it as a script", async () => {
    const before = process.argv;
    const exitCode = process.exitCode;
    const dir = tempDir();
    withEnv({ GITHUB_STEP_SUMMARY: undefined });
    process.argv = [
      process.execPath,
      resolve(".github/scripts/network.mjs"),
      "check",
      "--dir",
      dir,
    ];
    onTestFinished(() => {
      process.argv = before;
      process.exitCode = exitCode;
    });
    const printed = captureConsole();
    vi.resetModules();
    await import("../../../scripts/network.mjs");
    expect(printed.log[0]).toContain("No network reports");
    expect(process.exitCode).toBe(0);
  });
});
