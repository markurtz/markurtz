// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads .github/egress-hosts.txt, the one list of hosts CI jobs may reach, and matches hosts
 * against it. The setup action, the Network check (network.mjs), the local act proxy
 * (.mise/tasks/repo/lib/act.ts) and .github/tests/unit/firewall.test.ts all read the list
 * through this module. No dependencies: it runs with the runner's own Node before mise does.
 *
 * Usage:
 * - `node .github/scripts/egress.mjs hosts <group>...` prints the groups' hosts, one per line.
 * - `node .github/scripts/egress.mjs job <dir> <block|audit> <site> <allow> [<group>...]` is the
 *   firewall action's: it writes the job's hosts (its groups, or the setup groups when it names
 *   none, site's when `site` is "true", then `allow`'s lines) to `<dir>/allowed` and the mode to
 *   `<dir>/mode`, for the network report, and prints the hosts for the firewall, with no blank
 *   line.
 *
 * @module
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The host list, from the repo root. */
export const HOSTS_FILE = ".github/egress-hosts.txt";
/** The groups the setup action always lets through. */
export const SETUP_GROUPS = ["github", "github-files", "mise", "tools"];
/** Hosts jobs contact that nothing needs: never let through, never reported. */
export const UNNEEDED = "unneeded";
/**
 * GitHub's own runner services, whose hosts come and go: never let through, and the Network
 * check only warns about them.
 */
export const RUNNER = "runner";
/** A host or a `*.` wildcard: lower-case labels of letters, digits and hyphens. */
const HOST = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * @typedef {{ group: string, host: string, reason: string, line: number }} Entry
 */

/**
 * Parses the list. Throws, naming the line, on a host outside a group, a host with no reason,
 * a malformed host, or a host listed twice.
 *
 * @param {string} text The file's text.
 * @returns {Entry[]}
 */
export const parseHosts = (text) => {
  /** @type {Entry[]} */
  const entries = [];
  const seen = new Map();
  let group = "";
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const at = `${HOSTS_FILE}:${i + 1}`;
    if (!line || line.startsWith("#")) return;
    const header = /^\[([a-z][a-z0-9-]*)\]$/.exec(line);
    if (header) {
      group = header[1] ?? "";
      return;
    }
    const [host = "", ...rest] = line.split(/\s+/);
    const reason = rest.join(" ");
    if (!group) throw new Error(`${at}: ${host} comes before any [group]`);
    if (!HOST.test(host)) throw new Error(`${at}: "${host}" is not a host name`);
    if (!reason) throw new Error(`${at}: ${host} needs a reason after it`);
    if (seen.has(host))
      throw new Error(`${at}: ${host} is already listed on line ${seen.get(host)}`);
    seen.set(host, i + 1);
    entries.push({ group, host, reason, line: i + 1 });
  });
  return entries;
};

/** Reads and parses the list from `file`. */
export const readHosts = (file = HOSTS_FILE) => parseHosts(readFileSync(file, "utf8"));

/**
 * The hosts of the named groups, in file order.
 *
 * @param {readonly Pick<Entry, "group" | "host">[]} entries
 * @param {readonly string[]} groups
 */
export const groupHosts = (entries, groups) =>
  entries.filter((e) => groups.includes(e.group)).map((e) => e.host);

/**
 * Whether `host` is covered by `pattern`: the same name, or a subdomain of a `*.` pattern's
 * domain (bullfrog's rule; the bare domain itself is not covered).
 *
 * @param {string} host
 * @param {string} pattern
 */
export const matches = (host, pattern) => {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (!pattern.startsWith("*.")) return name === pattern;
  return name.endsWith(pattern.slice(1)) && name.length > pattern.length - 1;
};

/**
 * The first pattern in `patterns` that covers `host`, or undefined.
 *
 * @param {string} host
 * @param {readonly string[]} patterns
 */
export const covering = (host, patterns) => patterns.find((p) => matches(host, p));

/**
 * The list entry that covers `host`, or undefined.
 *
 * @template {Pick<Entry, "host">} T
 * @param {string} host
 * @param {readonly T[]} entries
 */
export const lookup = (host, entries) => entries.find((e) => matches(host, e.host));

/**
 * The line to add to the list for an unknown host, with a placeholder reason.
 *
 * @param {string} host
 */
export const lineFor = (host, reason = "<why the job needs it>") => `${host.padEnd(31)} ${reason}`;

/** The firewall modes. */
const MODES = ["block", "audit"];

/**
 * A job's hosts: its groups', site's when `site` is "true", then `allow`'s non-blank lines.
 *
 * @param {readonly Entry[]} entries The list.
 * @param {string} site The firewall action's `site` input.
 * @param {string} allow The firewall action's `allow` input.
 * @param {string[]} [groups] The job's groups: the setup action's unless named.
 */
export const jobHosts = (entries, site, allow, groups = SETUP_GROUPS) => [
  ...groupHosts(entries, site === "true" ? [...groups, "site"] : groups),
  ...allow
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean),
];

/**
 * Runs the CLI; returns the exit status.
 *
 * @param {string[]} argv
 */
export const main = (argv, file = HOSTS_FILE) => {
  const [command, ...args] = argv;
  if (command === "job" && args.length >= 4) {
    const [dir = "", mode = "", site = "", allow = "", ...named] = args;
    if (!MODES.includes(mode)) {
      console.error(`egress must be ${MODES.join(" or ")}, not ${mode}`);
      return 2;
    }
    const entries = readHosts(file);
    const unknown = named.filter((group) => !entries.some((e) => e.group === group));
    if (unknown.length) {
      console.error(`no such group in ${file}: ${unknown.join(", ")}`);
      return 2;
    }
    const hosts = jobHosts(entries, site, allow, named.length ? named : SETUP_GROUPS);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "allowed"), `${hosts.join("\n")}\n`);
    writeFileSync(join(dir, "mode"), `${mode}\n`);
    for (const host of hosts) console.log(host);
    return 0;
  }
  const groups = args;
  if (command !== "hosts" || !groups.length) {
    console.error(
      "usage: egress.mjs hosts <group>... | egress.mjs job <dir> <block|audit> <site> <allow> [<group>...]",
    );
    return 2;
  }
  const entries = readHosts(file);
  const known = new Set(entries.map((e) => e.group));
  const missing = groups.filter((g) => !known.has(g));
  if (missing.length) {
    console.error(`no such group in ${file}: ${missing.join(", ")}`);
    return 2;
  }
  for (const host of groupHosts(entries, groups)) console.log(host);
  return 0;
};

/* v8 ignore next -- runs only as a command */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.exitCode = main(process.argv.slice(2));
