// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A called workflow that reads a secret, itself or through a workflow it calls, gets it only
// when its caller passes secrets on: workers.yml's deploy found its environment's token empty
// while deploy.yml and main.yml passed none. Every call to such a workflow passes them.
import { describe, expect, test } from "vitest";
import { localPath, reachable, uncommented, workflows, type Workflow } from "../helpers/workflows";

/** Whether a workflow reads a secret itself, the built-in token aside. A comment reads none. */
const readsSecrets = (w: Pick<Workflow, "text">): boolean =>
  [...uncommented(w.text).matchAll(/\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g)].some(
    (m) => m[1] !== "GITHUB_TOKEN",
  );

/** The workflows that need secrets passed in: those that read one, and those that call them. */
const needingSecrets = (all: readonly Workflow[]): Set<string> =>
  reachable(
    all,
    all.filter(readsSecrets).map((w) => w.file),
    "callers",
  );

describe("called workflows get their secrets", { tags: ["smoke"] }, () => {
  test("every call to a workflow that needs secrets passes them all on", () => {
    const all = workflows();
    const needs = needingSecrets(all);
    expect(needs).toContain(".github/workflows/workers.yml");
    // `inherit`, not a mapping: a mapping with a name missing or misspelled leaves that secret
    // empty in the called workflow, which is the failure this rule is for.
    const missing = all.flatMap((w) =>
      w.jobs
        .filter((j) => needs.has(localPath(j.uses) ?? ""))
        .filter((j) => j.data["secrets"] !== "inherit")
        .map((j) => `${w.file} ${j.id}: calls ${j.uses} without secrets: inherit`),
    );
    expect(missing).toEqual([]);
  });

  test("a secret named in a comment is not a read", () => {
    expect(readsSecrets({ text: "# pass secrets.CF_TOKEN here\njobs: {} # secrets.X\n" })).toBe(
      false,
    );
    expect(readsSecrets({ text: "env:\n  T: ${{ secrets.GITHUB_TOKEN }}\n" })).toBe(false);
    expect(readsSecrets({ text: "env:\n  T: ${{ secrets.CF_TOKEN }} # why\n" })).toBe(true);
  });
});
