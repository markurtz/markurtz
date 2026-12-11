// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every entry of a dependency review's `allow-licenses` is an SPDX licence id
// or expression, checked against the SPDX lists. The action rejects anything else at run time,
// as it did with a bare `LLVM-exception`.
import { createRequire } from "node:module";
import { describe, expect, test } from "vitest";
import { allSteps, where } from "../../helpers/workflows";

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
      return fail(`${expression}: a licence id is missing`);
    const id = token.replace(/\+$/, "");
    if (!LICENSES.has(id.toLowerCase()) && !id.startsWith("LicenseRef-"))
      return fail(
        EXCEPTIONS.has(id.toLowerCase())
          ? `${id} is an exception: write it as <licence> WITH ${id}`
          : `${id} is not an SPDX licence id`,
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

describe("dependency review's licence list", { tags: ["smoke"] }, () => {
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
    ["LLVM-exception", "LLVM-exception is an exception: write it as <licence> WITH LLVM-exception"],
    ["MTI", "MTI is not an SPDX licence id"],
    ["MIT WITH Nothing-exception", "Nothing-exception is not an SPDX exception"],
    ["(MIT OR ISC", "(MIT OR ISC: a ( is never closed"],
    ["MIT ISC", "MIT ISC: unexpected ISC"],
    ["MIT AND", "MIT AND: a licence id is missing"],
  ])("%s", (expression, problem) => {
    expect(spdxProblem(expression)).toBe(problem);
  });
});
