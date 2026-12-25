// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What repo:scan says of a scanner's report.
 *
 * - `audit <report> <exit code>`: reads `mise audit --json`'s report. An advisory with a fix, or
 *   of high or critical severity, is an error and fails; the others are warnings. An audit that
 *   didn't run (no JSON, or nothing written with a non-zero exit) fails too.
 * - `sarif <file>`: prints each result a failed scan's SARIF report holds, since the report alone
 *   isn't in the log.
 *
 * Usage: `node .mise/tasks/repo/lib/scan-report.ts audit <report> <exit code> | sarif <file>`
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** One advisory, as `mise audit --json` lists it. */
type Advisory = {
  tool?: string;
  version?: string;
  id?: string;
  severity?: string | null;
  fixed?: string[] | null;
  summary?: string;
};

/** The severities that fail the scan with no fix to take. */
const FATAL = new Set(["high", "critical"]);

/**
 * The lines for an audit's report, and whether it fails.
 *
 * @param text The report mise wrote.
 * @param code mise's exit code, which is non-zero for any advisory and for an audit that broke.
 */
export const auditLines = (text: string, code: string): { lines: string[]; failed: boolean } => {
  const didNotRun = {
    lines: [`error: mise audit didn't run (exit ${code}); see its output above`],
    failed: true,
  };
  let advisories: Advisory[];
  try {
    const report = text.trim() ? (JSON.parse(text) as { vulnerabilities?: Advisory[] }) : undefined;
    if (!report && code !== "0") return didNotRun;
    advisories = report?.vulnerabilities ?? [];
  } catch {
    return didNotRun;
  }
  const fatal = (a: Advisory): boolean =>
    Boolean(a.fixed?.length) || FATAL.has((a.severity ?? "").toLowerCase());
  return {
    lines: advisories.map(
      (a) =>
        `${fatal(a) ? "error" : "warning"}: ${a.tool} ${a.version} ${a.id}` +
        ` (severity: ${a.severity || "-"}, fixed: ${a.fixed?.join(", ") || "none"}) - ${a.summary}`,
    ),
    failed: advisories.some(fatal),
  };
};

/** One result of a SARIF report, as far as a line needs it. */
type Result = {
  level?: string;
  ruleId?: string;
  message?: { text?: string };
  locations?: {
    physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } };
  }[];
};

/** One line for each result a SARIF report holds: its level, place, rule and message. */
export const sarifLines = (text: string): string[] =>
  ((JSON.parse(text) as { runs?: { results?: Result[] }[] }).runs ?? []).flatMap((run) =>
    (run.results ?? []).map((r) => {
      const where = r.locations?.[0]?.physicalLocation;
      const line = where?.region?.startLine;
      return `${r.level ?? "error"}: ${where?.artifactLocation?.uri ?? ""}${line ? `:${line}` : ""}: ${r.ruleId}: ${r.message?.text ?? ""}`;
    }),
  );

/** Runs a subcommand, printing its lines to stderr; resolves to the exit code. */
export const main = (args: readonly string[]): number => {
  const [command, file = "", code = "0"] = args;
  if (command === "audit") {
    const { lines, failed } = auditLines(readFileSync(file, "utf8"), code);
    for (const line of lines) console.error(line);
    return failed ? 1 : 0;
  }
  if (command === "sarif") {
    try {
      for (const line of sarifLines(readFileSync(file, "utf8"))) console.error(line);
    } catch {
      console.error(`${file}: the scanner wrote no SARIF to show`);
      return 1;
    }
    return 0;
  }
  console.error("usage: scan-report.ts audit <report> <exit code> | sarif <file>");
  return 2;
};

/* v8 ignore if -- runs only as a command; repo:scan runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
