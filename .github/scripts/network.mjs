// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Network check: which hosts a job reached outside its allowed list, read from the egress
 * firewall's log (bullfrogsec/bullfrog writes one JSON object per connection).
 *
 * The setup action leaves the job's firewall settings in an egress folder: `allowed` (the hosts
 * and `*.` patterns the job may reach, one per line), `mode` (`block`, or `audit` in PR jobs,
 * which only log), and an empty `install-failed` when the tool install failed after its retries.
 * A host is unlisted when no allowed pattern covers it and .github/egress-hosts.txt doesn't list
 * it under [unneeded].
 *
 * Usage:
 *   node .github/scripts/network.mjs report --dir <egress dir> --log <connections.log>
 *     --job <label> --status <job status> --out <dir>
 *   Writes <out>/network.json, a "### Network" job summary and annotations that tell a network
 *   failure from a code failure. Always exits 0.
 *
 *   node .github/scripts/network.mjs check --dir <dir>
 *   Merges every network.json under <dir> into a "### Network check" summary. Exits 1 when an
 *   audit-mode job reached an unlisted host, which main's firewall would block. A host the list
 *   keeps under [runner] (GitHub's own runner services, which come and go) gets a warning instead:
 *   main's firewall blocks it too, and main's jobs pass without it.
 *
 * @module
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { HOSTS_FILE, lineFor, lookup, matches, readHosts, RUNNER, UNNEEDED } from "./egress.mjs";

/** The command lines this script takes. */
export const USAGE = [
  "usage: network.mjs report --dir <egress dir> --log <connections.log> --job <label> --status <status> --out <dir>",
  "       network.mjs check --dir <dir>",
].join("\n");
/** The most process names kept per host. */
const MAX_PROCESSES = 5;
/** What the report says when the job has no firewall log. */
export const NO_LOG =
  "No firewall log: the firewall didn't run in this job (act, or a job without it).";
/** An IPv4 or IPv6 literal. */
const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:.]*)$/;

/**
 * @typedef {{ domain: string, process: string }} Connection
 * @typedef {{ host: string, processes: string[], known: string | null }} Host
 * @typedef {{ job: string, mode: string, status: string, installFailed: boolean, hosts: Host[] }} Report
 * @typedef {{ mode: string, allowed: string[], installFailed: boolean, found: boolean }} Egress
 */

/**
 * Escapes a workflow command's message: `%`, `\r` and `\n`.
 *
 * @param {unknown} text
 */
export const escapeData = (text) =>
  String(text).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/**
 * A workflow command line, its message escaped.
 *
 * @param {string} kind
 * @param {string} title
 * @param {string} message
 */
const command = (kind, title, message) => `::${kind} title=${title}::${escapeData(message)}`;

/**
 * A host name as the list spells it: lower-case, no trailing dot; "" for no name or an IP.
 *
 * @param {unknown} domain
 */
export const hostName = (domain) => {
  const name = String(domain ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  return !name || name === "unknown" || IP.test(name) ? "" : name;
};

/**
 * The connections in the firewall's log, skipping lines that aren't JSON objects.
 *
 * @param {string} text The log's text.
 * @returns {Connection[]}
 */
export const parseLog = (text) =>
  text.split("\n").flatMap((line) => {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return [];
    }
    if (!record || typeof record !== "object") return [];
    const process =
      record.processName || basename(String(record.executablePath ?? "")) || "unknown process";
    return [{ domain: hostName(record.domain), process }];
  });

/**
 * Reads a file, or returns undefined when it can't.
 *
 * @param {string} file
 */
const readText = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

/**
 * The job's firewall settings from the setup action's egress folder. A missing folder (the setup
 * action never ran) counts as block mode with nothing allowed.
 *
 * @param {string} dir The egress folder.
 * @returns {Egress}
 */
export const readEgress = (dir) => {
  const found = existsSync(dir);
  const allowed = (readText(join(dir, "allowed")) ?? "")
    .split("\n")
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith("#"));
  const mode = readText(join(dir, "mode"))?.trim() === "audit" ? "audit" : "block";
  return { mode, allowed, installFailed: existsSync(join(dir, "install-failed")), found };
};

/**
 * The hosts the job reached that its allowed list doesn't cover, sorted. Hosts the list keeps
 * under [unneeded] are left out; `known` names the group of a host the list has elsewhere.
 *
 * @param {Connection[]} connections
 * @param {string[]} allowed The job's allowed hosts and patterns.
 * @param {import("./egress.mjs").Entry[]} entries The parsed host list.
 * @returns {Host[]}
 */
export const findUnlisted = (connections, allowed, entries) => {
  const unneeded = entries.filter((e) => e.group === UNNEEDED);
  const listed = entries.filter((e) => e.group !== UNNEEDED);
  const hosts = new Map();
  for (const { domain, process } of connections) {
    if (!domain || allowed.some((p) => matches(domain, p)) || lookup(domain, unneeded)) continue;
    const host = hosts.get(domain) ?? { host: domain, processes: new Set() };
    host.processes.add(process);
    hosts.set(domain, host);
  }
  return [...hosts.values()]
    .map((h) => ({
      host: h.host,
      processes: [...h.processes].toSorted().slice(0, MAX_PROCESSES),
      known: lookup(h.host, listed)?.group ?? null,
    }))
    .toSorted((a, b) => a.host.localeCompare(b.host));
};

/**
 * What to do about a host: the setup input for one the list has, else the line to add.
 *
 * @param {string} host
 * @param {string | null} known The list's group for it, when it has one.
 */
export const advice = (host, known) => {
  if (known === RUNNER)
    return "it is one of GitHub's own runner services ([runner]): main's firewall blocks it and jobs pass without it, so add it nowhere unless a job on main fails for it";
  if (known === "site") return "it is in [site]: set the setup action's `site: true`";
  if (known) return `it is in [${known}]: add it to the setup action's \`allow\` input`;
  return `add this line to ${HOSTS_FILE}: ${lineFor(host)}`;
};

/**
 * A host and the processes that reached it.
 *
 * @param {Pick<Host, "host" | "processes">} h
 */
const who = (h) => `${h.host} (${h.processes.join(", ")})`;

/**
 * A host's advice as a sentence, for an annotation.
 *
 * @param {string} host
 * @param {string | null} known
 */
const sentence = (host, known) => {
  const text = advice(host, known);
  return `${text[0]?.toUpperCase()}${text.slice(1)}`;
};

/**
 * The annotations for one job: a network failure, a code failure, and unlisted hosts in audit mode.
 *
 * @param {Report} report
 * @returns {string[]}
 */
export const reportAnnotations = ({ mode, status, installFailed, hosts }) => {
  const lines = [];
  // GitHub's runner hosts are blocked on every job, passing or not: never the failure's cause.
  const blocked = hosts.filter((h) => h.known !== RUNNER);
  if (status === "failure") {
    if (mode === "block" && blocked.length)
      for (const h of blocked) {
        const fix = advice(h.host, h.known);
        lines.push(
          command(
            "error",
            "Network failure",
            `The firewall blocked ${who(h)}. If the job needs it, ${fix}`,
          ),
        );
      }
    else if (installFailed)
      lines.push(
        command(
          "error",
          "Network failure",
          "The tool install failed after every retry, and the firewall blocked nothing: a download host failed. Rerun the job.",
        ),
      );
    else
      lines.push(
        command(
          "notice",
          "Code failure",
          "The firewall blocked nothing this job reached, so the failure is in the code or its tests, not the network.",
        ),
      );
  }
  if (mode === "audit")
    for (const h of hosts)
      lines.push(
        command(
          "warning",
          "Unlisted host",
          `${who(h)}: main's firewall would block it. ${sentence(h.host, h.known)}`,
        ),
      );
  return lines;
};

/**
 * The job summary's "### Network" section.
 *
 * @param {Report} report
 * @param {boolean} found Whether the setup action's egress folder was there.
 * @returns {string[]}
 */
export const reportSummary = ({ job, mode, installFailed, hosts }, found) => {
  const lines = ["### Network", ""];
  lines.push(
    `${job}: firewall mode \`${mode}\`${mode === "audit" ? " (logs only; main's jobs block)" : ""}.`,
  );
  if (!found)
    lines.push(
      "",
      "The setup action didn't run in this job, so it counts as block mode with nothing allowed.",
    );
  if (installFailed) lines.push("", "The tool install failed after every retry.");
  lines.push("");
  if (!hosts.length) lines.push("Every host this job reached is in its allowed list.");
  else {
    lines.push("Hosts outside this job's allowed list:", "");
    for (const h of hosts)
      lines.push(`- \`${h.host}\` (${h.processes.join(", ")}): ${advice(h.host, h.known)}`);
  }
  return lines;
};

/**
 * Appends lines to the job summary, when there is one.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string[]} lines
 */
const summarize = (env, lines) => {
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n\n`, "utf8");
};

/** The host list's entries, or none when it can't be read. */
const readEntries = () => {
  try {
    return readHosts();
  } catch (error) {
    // Without the list every host reads as new, so say that the advice below can't be trusted.
    console.log(
      `::warning title=Network::Can't read ${HOSTS_FILE}, so a host it already lists is reported as new: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
};

/**
 * `report`: one job's unlisted hosts.
 *
 * @param {{ dir: string, log: string, job: string, status: string, out: string }} flags
 * @param {Record<string, string | undefined>} env
 */
const report = ({ dir, log, job, status, out }, env) => {
  const egress = readEgress(dir);
  const text = readText(log);
  const hosts =
    text === undefined ? [] : findUnlisted(parseLog(text), egress.allowed, readEntries());
  /** @type {Report} */
  const result = { job, mode: egress.mode, status, installFailed: egress.installFailed, hosts };
  // The report runs after a job's own steps, pass or fail: it must never fail the job itself.
  try {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "network.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    console.log(
      `::warning title=Network::Can't write the network report to ${out}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (text === undefined) {
    summarize(env, ["### Network", "", NO_LOG]);
    console.log(NO_LOG);
    return 0;
  }
  const summary = reportSummary(result, egress.found);
  summarize(env, summary);
  console.log(summary.join("\n"));
  for (const line of reportAnnotations(result)) console.log(line);
  return 0;
};

/**
 * @typedef {{ host: string, jobs: string[], processes: string[], modes: string[], known: string | null }} Merged
 */

/**
 * Every job's unlisted hosts, merged per host and sorted. Tolerates reports missing fields.
 *
 * @param {(Omit<Partial<Report>, "hosts"> & { job: string, mode: string, hosts?: (Partial<Host> & { host: string })[] })[]} reports
 * @returns {Merged[]}
 */
export const mergeReports = (reports) => {
  const hosts = new Map();
  for (const r of reports)
    for (const h of r.hosts ?? []) {
      const m = hosts.get(h.host) ?? {
        host: h.host,
        jobs: new Set(),
        processes: new Set(),
        modes: new Set(),
        known: null,
      };
      m.jobs.add(r.job);
      m.modes.add(r.mode);
      for (const p of h.processes ?? []) m.processes.add(p);
      m.known ??= h.known ?? null;
      hosts.set(h.host, m);
    }
  return [...hosts.values()]
    .map((m) => ({
      host: m.host,
      jobs: [...m.jobs].toSorted(),
      processes: [...m.processes].toSorted().slice(0, MAX_PROCESSES),
      modes: [...m.modes].toSorted(),
      known: m.known,
    }))
    .toSorted((a, b) => a.host.localeCompare(b.host));
};

/**
 * A markdown table cell.
 *
 * @param {string[]} items
 */
const cell = (items) => items.join(", ").replaceAll("|", "\\|");

/**
 * The "### Network check" summary for the merged hosts.
 *
 * @param {Merged[]} hosts
 * @returns {string[]}
 */
export const checkSummary = (hosts) => {
  const lines = ["### Network check", ""];
  if (!hosts.length) return [...lines, "Every job reached only listed hosts."];
  lines.push(
    "Hosts jobs reached outside their allowed lists (an `audit` job's host would be blocked on main):",
    "",
    "| Host | Jobs | Processes | Mode |",
    "| --- | --- | --- | --- |",
    ...hosts.map(
      (h) => `| \`${h.host}\` | ${cell(h.jobs)} | ${cell(h.processes)} | ${cell(h.modes)} |`,
    ),
  );
  const fresh = hosts.filter((h) => !h.known);
  if (fresh.length)
    lines.push(
      "",
      `Add these lines to ${HOSTS_FILE}, each with the reason the job needs it:`,
      "",
      "```text",
      ...fresh.map((h) => lineFor(h.host)),
      "```",
    );
  const known = hosts.filter((h) => h.known);
  if (known.length)
    lines.push(
      "",
      ...known.map((h) => `- \`${h.host}\` (${h.jobs.join(", ")}): ${advice(h.host, h.known)}`),
    );
  return lines;
};

/**
 * One error per host an audit-mode job reached; a warning for one under [runner].
 *
 * @param {Merged[]} hosts
 */
export const checkAnnotations = (hosts) =>
  hosts
    .filter((h) => h.modes.includes("audit"))
    .map((h) =>
      command(
        h.known === RUNNER ? "warning" : "error",
        "Network",
        `${h.host} (${h.processes.join(", ")}), reached by ${h.jobs.join(", ")}: main's firewall would block it. ${sentence(h.host, h.known)}`,
      ),
    );

/**
 * Every network.json under `dir`.
 *
 * @param {string} dir
 */
const findReports = (dir) => {
  let names;
  try {
    names = readdirSync(dir, { recursive: true });
  } catch {
    return [];
  }
  return names
    .map(String)
    .filter((name) => basename(name) === "network.json")
    .toSorted()
    .flatMap((name) => {
      try {
        const read = JSON.parse(readFileSync(join(dir, name), "utf8"));
        // JSON that is no object, such as null, is no report either.
        if (!read || typeof read !== "object") throw new Error("not an object");
        return [read];
      } catch {
        console.error(`Skipping ${join(dir, name)}: not a network report.`);
        return [];
      }
    });
};

/**
 * `check`: every job's unlisted hosts.
 *
 * @param {{ dir: string }} flags
 * @param {Record<string, string | undefined>} env
 */
const check = ({ dir }, env) => {
  const reports = findReports(dir);
  if (!reports.length) {
    const lines = [
      "### Network check",
      "",
      `No network reports under ${dir}: no job reported its hosts.`,
    ];
    summarize(env, lines);
    console.log(lines.join("\n"));
    return 0;
  }
  const hosts = mergeReports(reports);
  const lines = checkSummary(hosts);
  summarize(env, lines);
  console.log(lines.join("\n"));
  for (const line of checkAnnotations(hosts)) console.log(line);
  // A host main's firewall would block fails the check; the runner's own services only warn.
  return hosts.some((h) => h.modes.includes("audit") && h.known !== RUNNER) ? 1 : 0;
};

/**
 * The flags each subcommand needs.
 *
 * @type {Record<string, string[]>}
 */
const FLAGS = { report: ["dir", "log", "job", "status", "out"], check: ["dir"] };

/**
 * Runs a subcommand and returns its exit code: 2 for bad usage.
 *
 * @param {string[]} argv The arguments after the script's path.
 * @param {Record<string, string | undefined>} env The environment, for $GITHUB_STEP_SUMMARY.
 */
export const main = (argv, env = process.env) => {
  const [sub = "", ...rest] = argv;
  const flags = Object.hasOwn(FLAGS, sub) ? FLAGS[sub] : undefined;
  /** @type {Record<string, string>} */
  const values = {};
  try {
    if (!flags) throw new Error(`unknown command "${sub}"`);
    const parsed = parseArgs({
      args: rest,
      options: Object.fromEntries(flags.map((f) => [f, { type: /** @type {const} */ ("string") }])),
      strict: true,
    }).values;
    for (const f of flags) if (typeof parsed[f] === "string") values[f] = parsed[f];
    const missing = flags.filter((f) => values[f] === undefined);
    if (missing.length) throw new Error(`missing ${missing.map((f) => `--${f}`).join(", ")}`);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 2;
  }
  // Every flag of the subcommand is there: the check above refused a missing one.
  return sub === "report"
    ? report(/** @type {Parameters<typeof report>[0]} */ (values), env)
    : check(/** @type {Parameters<typeof check>[0]} */ (values), env);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.exitCode = main(process.argv.slice(2));
