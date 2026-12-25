// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Network check: which hosts a job reached outside its allowed list, from the egress
// firewall's log, and the merged check that fails a PR when main's firewall would block one.
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  advice,
  checkAnnotations,
  checkSummary,
  escapeData,
  findUnlisted,
  hostName,
  main,
  mergeReports,
  NO_LOG,
  parseLog,
  readEgress,
  reportAnnotations,
  reportSummary,
  USAGE,
} from "../../../scripts/network.mjs";
import { parseHosts } from "../../../scripts/egress.mjs";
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
const ENTRIES = parseHosts(LIST);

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

describe("parsing", { tags: ["sanity"] }, () => {
  test("hostName lower-cases, drops the trailing dot, and skips unknown and IPs", () => {
    expect(hostName("Api.GitHub.com.")).toBe("api.github.com");
    expect(hostName("unknown")).toBe("");
    expect(hostName("192.168.0.1")).toBe("");
    expect(hostName("2001:db8::1")).toBe("");
    expect(hostName(undefined)).toBe("");
  });

  test("parseLog skips malformed lines and names the process", () => {
    const log = parseLog(
      [
        entry("a.com"),
        entry("b.com", { processName: "", executablePath: "/opt/bin/tool" }),
        JSON.stringify({ domain: "c.com" }),
        "{",
        "3",
      ].join("\n"),
    );
    expect(log).toEqual([
      { domain: "a.com", process: "curl" },
      { domain: "b.com", process: "tool" },
      { domain: "c.com", process: "unknown process" },
    ]);
  });

  test("escapeData escapes %, CR and LF", () => {
    expect(escapeData("100%\r\nnext")).toBe("100%25%0D%0Anext");
  });
});

describe("readEgress", { tags: ["sanity"] }, () => {
  test("reads the allowed list, mode and install failure", () => {
    const dir = tempDir({
      allowed: "GitHub.com\n# note\n\n*.actions.githubusercontent.com\n",
      mode: "audit\n",
      "install-failed": "",
    });
    expect(readEgress(dir)).toEqual({
      mode: "audit",
      allowed: ["github.com", "*.actions.githubusercontent.com"],
      installFailed: true,
      found: true,
    });
  });

  test("a missing folder is block mode with nothing allowed", () => {
    expect(readEgress(join(tempDir(), "none"))).toEqual({
      mode: "block",
      allowed: [],
      installFailed: false,
      found: false,
    });
  });
});

describe("findUnlisted", { tags: ["sanity"] }, () => {
  test("keeps hosts outside the allowed list and [unneeded], sorted, with their group", () => {
    const hosts = findUnlisted(
      parseLog(LOG),
      ["github.com", "*.actions.githubusercontent.com"],
      ENTRIES,
    );
    expect(hosts).toEqual([
      {
        host: "evil.example.com",
        processes: ["curl", "node"],
        known: null,
      },
      {
        host: "markurtz.com",
        processes: ["curl"],
        known: "site",
      },
    ]);
  });

  test("names [runner] for a GitHub runner host, though it is a subdomain of an allowed name", () => {
    const entries = parseHosts(
      "[github]\napi.github.com The API\n[runner]\n*.github.com Runner services\n",
    );
    const log = ["api.github.com", "actions-proxy.github.com"].map((domain) => ({
      domain,
      process: "pnpm",
    }));
    expect(findUnlisted(log, ["github.com"], entries).map((h) => [h.host, h.known])).toEqual([
      ["actions-proxy.github.com", "runner"],
      ["api.github.com", "github"],
    ]);
  });

  test("keeps at most five processes", () => {
    const log = ["a", "b", "c", "d", "e", "f"].map((p) => ({
      domain: "x.com",
      process: p,
    }));
    const [x] = findUnlisted(log, [], []);
    expect(x?.processes).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("annotations and summary", { tags: ["sanity"] }, () => {
  const base = { job: "Test (web)", mode: "block", status: "success", installFailed: false };

  test("advice names the setup input for a listed host, else the line to add", () => {
    expect(advice("markurtz.com", "site")).toBe(
      "it is in [site]: set the setup action's `site: true`",
    );
    expect(advice("api.cloudflare.com", "cloudflare")).toContain("`allow` input");
    expect(advice("x.com", null)).toMatch(/^add this line to \.github\/egress-hosts\.txt: x\.com /);
  });

  test("a blocked host is a network failure", () => {
    const lines = reportAnnotations({
      ...base,
      status: "failure",
      hosts: [host("x.com"), host("markurtz.com", "site", ["node", "curl"])],
    });
    expect(lines).toEqual([
      expect.stringMatching(
        /^::error title=Network failure::The firewall blocked x\.com \(curl\)\. If the job needs it, add this line to \.github\/egress-hosts\.txt: x\.com +<why/,
      ),
      "::error title=Network failure::The firewall blocked markurtz.com (node, curl). If the job needs it, it is in [site]: set the setup action's `site: true`",
    ]);
  });

  test("a failed install with nothing blocked is a network failure", () => {
    expect(
      reportAnnotations({ ...base, status: "failure", installFailed: true, hosts: [] }),
    ).toEqual([
      "::error title=Network failure::The tool install failed after every retry, and the firewall blocked nothing: a download host failed. Rerun the job.",
    ]);
  });

  test("any other failure is a code failure", () => {
    expect(reportAnnotations({ ...base, status: "failure", hosts: [] })).toEqual([
      expect.stringMatching(/^::notice title=Code failure::The firewall blocked nothing/),
    ]);
  });

  test("GitHub's runner hosts, blocked on every job, never make a failure the network's", () => {
    const runner = host("glb-1a2b.github.com", "runner");
    expect(reportAnnotations({ ...base, status: "failure", hosts: [runner] })).toEqual([
      expect.stringMatching(/^::notice title=Code failure::/),
    ]);
    expect(
      reportAnnotations({ ...base, status: "failure", installFailed: true, hosts: [runner] }),
    ).toEqual([expect.stringMatching(/^::error title=Network failure::The tool install failed/)]);
  });

  test("audit mode warns about each unlisted host, whatever the status", () => {
    const lines = reportAnnotations({
      ...base,
      mode: "audit",
      status: "failure",
      hosts: [host("x.com\nhi"), host("api.cloudflare.com", "cloudflare")],
    });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^::notice title=Code failure::/);
    expect(lines[1]).toMatch(
      /^::warning title=Unlisted host::x\.com%0Ahi \(curl\): main's firewall would block it\. Add this line to \.github\/egress-hosts\.txt: /,
    );
    expect(lines[2]).toBe(
      "::warning title=Unlisted host::api.cloudflare.com (curl): main's firewall would block it. It is in [cloudflare]: add it to the setup action's `allow` input",
    );
    expect(reportAnnotations({ ...base, hosts: [host("x.com")] })).toEqual([]);
  });

  test("the summary gives the mode and each host's fix", () => {
    const text = reportSummary(
      { ...base, mode: "audit", installFailed: true, hosts: [host("x.com")] },
      false,
    ).join("\n");
    expect(text).toContain("### Network");
    expect(text).toContain("firewall mode `audit` (logs only");
    expect(text).toContain("The setup action didn't run");
    expect(text).toContain("The tool install failed");
    expect(text).toMatch(/- `x\.com` \(curl\): add this line/);
    const clean = reportSummary({ ...base, hosts: [] }, true).join("\n");
    expect(clean).toContain("firewall mode `block`.");
    expect(clean).toContain("Every host this job reached is in its allowed list.");
    expect(clean).not.toContain("setup action didn't run");
  });
});

describe("merging", { tags: ["sanity"] }, () => {
  const reports = [
    {
      job: "B",
      mode: "audit",
      status: "success",
      installFailed: false,
      hosts: [host("x.com", null, ["node"]), host("markurtz.com", "site")],
    },
    { job: "A", mode: "block", status: "success", installFailed: false, hosts: [host("x.com")] },
    { job: "C", mode: "block", status: "success", installFailed: false },
    {
      job: "D",
      mode: "block",
      status: "success",
      installFailed: false,
      hosts: [{ host: "y.com" }],
    },
  ];

  test("merges each host's jobs, processes, modes and group", () => {
    expect(mergeReports(reports)).toEqual([
      { host: "markurtz.com", jobs: ["B"], processes: ["curl"], modes: ["audit"], known: "site" },
      {
        host: "x.com",
        jobs: ["A", "B"],
        processes: ["curl", "node"],
        modes: ["audit", "block"],
        known: null,
      },
      { host: "y.com", jobs: ["D"], processes: [], modes: ["block"], known: null },
    ]);
  });

  test("the summary has a table, lines to paste and advice; errors only for audit hosts", () => {
    const merged = mergeReports(reports);
    const text = checkSummary(merged).join("\n");
    expect(text).toContain("| `x.com` | A, B | curl, node | audit, block |");
    expect(text).toMatch(/```text\nx\.com +<why[^\n]*\ny\.com +<why[^\n]*\n```/);
    expect(text).toContain("- `markurtz.com` (B): it is in [site]");
    expect(checkAnnotations(merged)).toEqual([
      "::error title=Network::markurtz.com (curl), reached by B: main's firewall would block it. It is in [site]: set the setup action's `site: true`",
      expect.stringMatching(/^::error title=Network::x\.com \(curl, node\), reached by A, B: /),
    ]);
  });

  test("table cells escape pipes; no new hosts means no lines to paste", () => {
    const text = checkSummary(
      mergeReports([
        {
          job: "A|B",
          mode: "block",
          status: "success",
          installFailed: false,
          hosts: [host("markurtz.com", "site")],
        },
      ]),
    ).join("\n");
    expect(text).toContain("| A\\|B |");
    expect(text).not.toContain("```");
    expect(checkSummary([]).join("\n")).toContain("Every job reached only listed hosts.");
  });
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
