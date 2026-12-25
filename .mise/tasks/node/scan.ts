#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
//MISE description="Fail on a runtime dependency license outside the allowlist"
//MISE hide=true
//USAGE flag "--sarif-dir <dir>" help="Ignored: the license check writes no SARIF"
//USAGE flag "--settings" help="Ignored: settings are repo's"
//USAGE flag "--filter <package>" help="Only this workspace package's dependencies, such as @markurtz/api"

/**
 * Checks every runtime dependency's license (`pnpm licenses list --prod`) against
 * the allowlist below, and fails on any that does not satisfy it. An SPDX
 * expression passes when its OR/AND/WITH logic holds with the allowed ids.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** SPDX license ids (lowercase) a runtime dependency may use. */
export const ALLOWED = new Set([
  "0bsd",
  "apache-2.0",
  "apache-2.0 with llvm-exception",
  "blueoak-1.0.0",
  "bsd-2-clause",
  "bsd-3-clause",
  "cc-by-3.0",
  "cc-by-4.0",
  "cc0-1.0",
  "isc",
  "mit",
  "mpl-2.0",
  "ofl-1.1",
  "psf-2.0",
  "unicode-3.0",
  "unicode-dfs-2016",
  "zlib",
]);

/**
 * Packages allowed despite their license, each with why. Matched by name prefix
 * and exact license, so a new license or another package still fails.
 */
export const EXCEPTIONS: readonly { prefix: string; license: string; reason: string }[] = [
  {
    prefix: "@img/sharp-libvips-",
    license: "LGPL-3.0-or-later",
    reason:
      "sharp's image library: used by Astro at build time and by the Site manager on this machine, never shipped in the site",
  },
  {
    prefix: "@img/sharp-wasm32",
    license: "Apache-2.0 AND LGPL-3.0-or-later AND MIT",
    reason:
      "sharp's WebAssembly build of the same library: build time and the local Site manager only",
  },
  {
    prefix: "@img/sharp-win32-",
    license: "Apache-2.0 AND LGPL-3.0-or-later",
    reason:
      "sharp's Windows builds of the same library: build time and the local Site manager only",
  },
];

/** What an SPDX expression is built with, which no license is called. */
const RESERVED = new Set(["(", ")", "AND", "OR", "WITH"]);

/** pnpm's JSON: packages grouped by license expression. */
export type Report = Record<string, { name: string; versions?: string[] }[]>;

/**
 * Whether an SPDX expression holds when only the allowed ids are true.
 *
 * @param expression Such as `MIT OR (Apache-2.0 AND BSD-3-Clause)`.
 * @returns false for an expression it cannot parse.
 */
export const satisfies = (expression: string): boolean => {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = (): string | undefined => tokens[at]?.toUpperCase();
  const fail = (): never => {
    throw new SyntaxError(expression);
  };
  /** The next token as a license or exception id: never a bracket or an operator. */
  const name = (): string => {
    const id = tokens[at++] ?? fail();
    return RESERVED.has(id.toUpperCase()) ? fail() : id;
  };
  const term = (): boolean => {
    if (tokens[at] === "(") {
      at += 1;
      const value = or();
      if (tokens[at++] !== ")") fail();
      return value;
    }
    const id = name();
    if (peek() !== "WITH") return ALLOWED.has(id.toLowerCase());
    at += 1;
    return ALLOWED.has(`${id} with ${name()}`.toLowerCase());
  };
  const and = (): boolean => {
    let value = term();
    while (peek() === "AND") {
      at += 1;
      value = term() && value;
    }
    return value;
  };
  const or = (): boolean => {
    let value = and();
    while (peek() === "OR") {
      at += 1;
      value = and() || value;
    }
    return value;
  };
  try {
    const value = or();
    return at === tokens.length && value;
  } catch {
    return false;
  }
};

export const excepted = (name: string, license: string): boolean =>
  EXCEPTIONS.some((e) => name.startsWith(e.prefix) && e.license === license);

/** The packages outside the allowlist in a pnpm license report, one message each, naming `block`. */
export const problems = (
  report: Report,
  block = "node",
): { checked: number; messages: string[] } => {
  let checked = 0;
  const messages: string[] = [];
  for (const [license, packages] of Object.entries(report))
    for (const pkg of packages) {
      checked += 1;
      if (satisfies(license) || excepted(pkg.name, license)) continue;
      messages.push(
        `${block}:scan: ${pkg.name}@${(pkg.versions ?? []).join(",")} uses ${JSON.stringify(license)}, which is not on the allowlist`,
      );
    }
  return { checked, messages };
};

/** pnpm's arguments for one workspace package, or none for the root package's own (it has no runtime dependencies). */
export const filterOf = (env: NodeJS.ProcessEnv): string[] =>
  env["usage_filter"] ? ["--filter", env["usage_filter"]] : [];

/**
 * Checks the runtime dependencies' licenses. Returns the exit code.
 *
 * @param list Runs `pnpm licenses list --prod --json`; tests pass their own.
 */
export const main = (
  env: NodeJS.ProcessEnv = process.env,
  list: () => string = () =>
    execFileSync("pnpm", [...filterOf(env), "licenses", "list", "--prod", "--json"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
): number => {
  if (env["usage_settings"] === "true") return 0;
  const filter = env["usage_filter"];
  let report: Report;
  try {
    report = JSON.parse(list() || "{}") as Report;
  } catch {
    console.error("error: pnpm licenses list printed no JSON, so no license was checked");
    return 1;
  }
  // Every line names the project whose packages these are, as every task's heading does: in a
  // scan of several projects, a refused license says which one brought it in.
  const block = env["TASK_BLOCK"] ?? "node";
  const { checked, messages } = problems(report, block);
  // A package with no runtime dependency and a filter that names no package both check nothing:
  // pnpm prints the same for each, so say it, for the one who mistyped a name.
  if (filter && checked === 0)
    console.log(`warning: ${filter} has no runtime package to check; a wrong name reads the same`);
  for (const message of messages) {
    console.error(`error: ${message}`);
    if (env["CI"] === "true") console.log(`::error::${message}`);
  }
  console.log(
    `-- ${block}: checked ${checked} runtime packages (${messages.length} outside the allowlist)`,
  );
  return messages.length > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main();
