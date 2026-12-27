// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every entry of a dependency review's `allow-licenses` is an SPDX license id
// or expression, checked against the SPDX lists. The action rejects anything else at run time,
// as it did with a bare `LLVM-exception`. Its license exceptions name every platform package of
// sharp's image library the lockfile lists, so a sharp update never fails on a new one. Its
// licenses match node:scan's, and node:scan excuses each npm package it allows by license.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, test } from "vitest";
import { main as scan } from "../../../.mise/tasks/node/scan.ts";
import { allSteps, where } from "../helpers/workflows";
import { captureConsole } from "@markurtz/testing/console";

const require = createRequire(import.meta.url);
const LICENSES = new Set((require("spdx-license-ids") as string[]).map((id) => id.toLowerCase()));
const EXCEPTIONS = new Set((require("spdx-exceptions") as string[]).map((id) => id.toLowerCase()));

const DEPENDENCY_REVIEW = /^actions\/dependency-review-action@/;

/** What's wrong with one SPDX expression, or nothing: ids, `+`, WITH, AND, OR and parentheses. */
const spdxProblem = (expression: string): string | undefined => {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  let problem: string | undefined;
  const fail = (why: string): false => {
    problem ??= why;
    return false;
  };
  const license = (): boolean => {
    const token = tokens[at++];
    if (token === "(") {
      if (!compound()) return false;
      return tokens[at++] === ")" || fail(`${expression}: a ( is never closed`);
    }
    if (!token || ["AND", "OR", "WITH", ")"].includes(token))
      return fail(`${expression}: a license id is missing`);
    const id = token.replace(/\+$/, "");
    if (!LICENSES.has(id.toLowerCase()) && !id.startsWith("LicenseRef-"))
      return fail(
        EXCEPTIONS.has(id.toLowerCase())
          ? `${id} is an exception: write it as <license> WITH ${id}`
          : `${id} is not an SPDX license id`,
      );
    if (tokens[at] !== "WITH") return true;
    at++;
    const exception = tokens[at++] ?? "";
    return EXCEPTIONS.has(exception.toLowerCase()) || fail(`${exception} is not an SPDX exception`);
  };
  const compound = (): boolean => {
    if (!license()) return false;
    while (tokens[at] === "AND" || tokens[at] === "OR") {
      at++;
      if (!license()) return false;
    }
    return true;
  };
  if (compound() && at < tokens.length) fail(`${expression}: unexpected ${tokens[at]}`);
  return problem;
};

describe("dependency review's license list", { tags: ["smoke"] }, () => {
  test("every allow-licenses entry is an SPDX id or expression", () => {
    const problems = allSteps()
      .filter((s) => DEPENDENCY_REVIEW.test(s.uses ?? ""))
      .flatMap((s) =>
        String(s.with["allow-licenses"] ?? "")
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
          .flatMap((entry) => {
            const problem = spdxProblem(entry);
            return problem ? [`${where(s)}: ${problem}`] : [];
          }),
      );
    expect(problems).toEqual([]);
  });
});

describe("spdxProblem", { tags: ["sanity"] }, () => {
  test.each([
    ["MIT", undefined],
    ["Apache-2.0 WITH LLVM-exception", undefined],
    ["(MIT OR Apache-2.0) AND BSD-3-Clause", undefined],
    ["Apache-2.0+", undefined],
    ["LicenseRef-custom", undefined],
    ["LLVM-exception", "LLVM-exception is an exception: write it as <license> WITH LLVM-exception"],
    ["MTI", "MTI is not an SPDX license id"],
    ["MIT WITH Nothing-exception", "Nothing-exception is not an SPDX exception"],
    ["(MIT OR ISC", "(MIT OR ISC: a ( is never closed"],
    ["MIT ISC", "MIT ISC: unexpected ISC"],
    ["MIT AND", "MIT AND: a license id is missing"],
  ])("%s", (expression, problem) => {
    expect(spdxProblem(expression)).toBe(problem);
  });
});

describe("the dependency review's exceptions", { tags: ["smoke"] }, () => {
  test("allow every platform package of sharp's image library the lockfile lists, and no other", () => {
    const locked = [
      ...new Set(
        readFileSync("pnpm-lock.yaml", "utf8").match(/@img\/sharp-libvips-[a-z0-9-]+/g) ?? [],
      ),
    ].toSorted();
    const listed = allSteps()
      .filter((s) => DEPENDENCY_REVIEW.test(s.uses ?? ""))
      .flatMap((s) => String(s.with["allow-dependencies-licenses"] ?? "").split(","))
      .map((entry) => decodeURIComponent(entry.trim().replace(/^pkg:npm\//, "")))
      .filter((name) => name.startsWith("@img/sharp-libvips-"))
      .toSorted();
    expect(locked.length).toBeGreaterThan(0);
    expect(listed).toEqual(locked);
  });
});

/** The dependency review step's entries for one key, split on commas. */
const reviewEntries = (key: string): string[] =>
  allSteps()
    .filter((s) => DEPENDENCY_REVIEW.test(s.uses ?? ""))
    .flatMap((s) => String(s.with[key] ?? "").split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);

/** Of the packages in a license report, the names node:scan refuses. */
const refusedBy = (report: Record<string, { name: string }[]>): Set<string> => {
  const printed = captureConsole();
  scan({}, () => JSON.stringify(report));
  return new Set(
    printed.error.map((line) => /^error: node:scan: (.+)@ uses /.exec(line)?.[1] ?? line),
  );
};

/** The licenses of sharp's builds, which node:scan excuses for those packages alone. */
const SHARP = [
  "LGPL-3.0-or-later",
  "Apache-2.0 AND LGPL-3.0-or-later AND MIT",
  "Apache-2.0 AND LGPL-3.0-or-later",
];
/** The packages of these node:scan excuses under one of those licenses. */
const excusedByScan = (names: readonly string[]): string[] => {
  const refused = SHARP.map((license) => refusedBy({ [license]: names.map((name) => ({ name })) }));
  return names.filter((name) => refused.some((set) => !set.has(name)));
};

/** The npm packages the review excuses, by name. */
const excused = (): string[] =>
  reviewEntries("allow-dependencies-licenses")
    .filter((purl) => purl.startsWith("pkg:npm/"))
    .map((purl) => decodeURIComponent(purl.slice("pkg:npm/".length)));
/** Every package name the lockfile holds. */
const locked = (): Set<string> =>
  new Set(
    [...readFileSync("pnpm-lock.yaml", "utf8").matchAll(/^ {2}'?((?:@[\w.-]+\/)?[\w.-]+)@/gm)].map(
      (m) => m[1] ?? "",
    ),
  );

describe("the dependency review and node:scan", { tags: ["smoke"] }, () => {
  test("allow the same licenses", () => {
    // Every license SPDX lists, alone and with each exception, each as a package of its own.
    const every = [...LICENSES].flatMap((id) =>
      ["", ...EXCEPTIONS].map((exception) => (exception ? `${id} with ${exception}` : id)),
    );
    const refused = refusedBy(Object.fromEntries(every.map((id) => [id, [{ name: id }]])));
    expect(
      reviewEntries("allow-licenses")
        .map((id) => id.toLowerCase())
        .toSorted(),
    ).toEqual(every.filter((id) => !refused.has(id)).toSorted());
  });

  test("node:scan excuses every sharp package the review allows", () => {
    const npm = excused().filter((name) => name.startsWith("@img/sharp-"));
    expect(npm.length).toBeGreaterThan(0);
    expect(excusedByScan(npm)).toEqual(npm);
  });

  test("the review allows every locked package node:scan excuses", () => {
    const names = excusedByScan([...locked()]);
    expect(names.length).toBeGreaterThan(SHARP.length);
    expect(names.filter((name) => !excused().includes(name))).toEqual([]);
  });

  test("the review excuses no package the lockfile no longer holds", () => {
    const held = locked();
    expect(held.size).toBeGreaterThan(100);
    expect(excused().filter((name) => !held.has(name))).toEqual([]);
  });
});
