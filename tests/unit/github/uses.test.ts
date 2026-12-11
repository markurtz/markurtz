// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every `uses:` is `./` to a path that exists, or a third-party action pinned
// to a 40-character commit SHA with its version in a comment. `$/` fails on pull requests,
// and act and GitHub Enterprise Server can't read it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { actions, readWorkflow, where, workflows } from "../../helpers/workflows";

/** A third-party reference: owner/repo, an optional path, a full SHA, then `# v…`. */
const PINNED = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;
const VERSION_COMMENT = /#\s*v\d/;

/**
 * What's wrong with one `uses:` value, or nothing.
 *
 * @param value The reference.
 * @param line Its line as written, for the version comment.
 * @param exists Whether a repo path exists.
 */
const usesProblem = (
  value: string,
  line: string,
  exists: (path: string) => boolean = existsSync,
): string | undefined => {
  if (value.startsWith("./")) {
    const path = value.slice(2);
    const found = /\.ya?ml$/.test(path)
      ? exists(path)
      : ["action.yml", "action.yaml"].some((f) => exists(join(path, f)));
    return found ? undefined : `${value}: no such workflow or action`;
  }
  if (value.startsWith("$/")) return `${value}: use ./ after a checkout, not $/`;
  if (value.startsWith("docker://")) return `${value}: no container actions`;
  if (!PINNED.test(value)) return `${value}: pin to a full commit SHA`;
  if (!VERSION_COMMENT.test(line)) return `${value}: add the version in a comment (# vX.Y.Z)`;
  return undefined;
};

/** Every `uses:` in the workflows and actions, with where it is. */
const allUses = (): { at: string; value: string; line: string }[] => [
  ...workflows().flatMap((w) =>
    w.jobs.flatMap((j) => [
      ...(j.uses ? [{ at: where(j), value: j.uses, line: j.usesLine ?? "" }] : []),
      ...j.steps.flatMap((s) =>
        s.uses ? [{ at: where(s), value: s.uses, line: s.usesLine ?? "" }] : [],
      ),
    ]),
  ),
  ...actions().flatMap((a) =>
    a.steps.flatMap((s) =>
      s.uses ? [{ at: where(s), value: s.uses, line: s.usesLine ?? "" }] : [],
    ),
  ),
];

describe("action and workflow references", { tags: ["smoke"] }, () => {
  test("every uses: is ./ to a path that exists, or pinned to a SHA with its version", () => {
    const problems = allUses().flatMap(({ at, value, line }) => {
      const problem = usesProblem(value, line);
      return problem ? [`${at}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });
});

/** The repo paths the samples have. */
const exists = (p: string): boolean =>
  [".github/actions/setup/action.yml", ".github/workflows/ci.yml"].includes(p);

describe("usesProblem", { tags: ["sanity"] }, () => {
  const sha = "f".repeat(40);
  test.each([
    ["./.github/actions/setup", "", undefined],
    ["./.github/workflows/ci.yml", "", undefined],
    ["./.github/actions/nothing", "", "./.github/actions/nothing: no such workflow or action"],
    ["$/.github/actions/setup", "", "$/.github/actions/setup: use ./ after a checkout, not $/"],
    [
      "actions/checkout@v7",
      "uses: actions/checkout@v7",
      "actions/checkout@v7: pin to a full commit SHA",
    ],
    [`actions/checkout@${sha}`, `uses: actions/checkout@${sha} # v7.0.1`, undefined],
    [`github/codeql-action/init@${sha}`, `uses: github/codeql-action/init@${sha} # v4`, undefined],
    [
      `actions/checkout@${sha}`,
      `uses: actions/checkout@${sha}`,
      `actions/checkout@${sha}: add the version in a comment (# vX.Y.Z)`,
    ],
    ["docker://alpine", "", "docker://alpine: no container actions"],
  ])("%s", (value, line, problem) => {
    expect(usesProblem(value, line, exists)).toBe(problem);
  });

  test("a sample workflow's references are read with their lines", () => {
    const w = readWorkflow(
      "sample.yml",
      `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - uses: actions/checkout@v7 # v7\n`,
    );
    const step = w.jobs[0]?.steps[0];
    expect(step?.line).toBe(6);
    expect(usesProblem(step?.uses ?? "", step?.usesLine ?? "")).toBe(
      "actions/checkout@v7: pin to a full commit SHA",
    );
  });
});
