// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A called workflow that reads a secret, itself or through a workflow it calls, gets it only
// when its caller passes secrets on: workers.yml's deploy found its environment's token empty
// while deploy.yml and main.yml passed none. Every call to such a workflow passes them.
import { basename } from "node:path";
import { describe, expect, test } from "vitest";
import { workflows, type Workflow } from "../../helpers/workflows";

/** The secrets a workflow reads itself, the built-in token aside. */
const readsSecrets = (w: Workflow): boolean =>
  [...w.text.matchAll(/\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g)].some((m) => m[1] !== "GITHUB_TOKEN");

/** The workflows that need secrets passed in: those that read one, and those that call them. */
const needingSecrets = (all: readonly Workflow[]): Set<string> => {
  const needs = new Set(all.filter(readsSecrets).map((w) => basename(w.file)));
  for (let grew = true; grew;) {
    grew = false;
    for (const w of all) {
      const name = basename(w.file);
      const calls = w.jobs.some((j) => j.uses && needs.has(basename(j.uses)));
      if (calls && !needs.has(name)) {
        needs.add(name);
        grew = true;
      }
    }
  }
  return needs;
};

describe("called workflows get their secrets", { tags: ["smoke"] }, () => {
  test("every call to a workflow that needs secrets passes them on", () => {
    const all = workflows();
    const needs = needingSecrets(all);
    expect(needs).toContain("workers.yml");
    const missing = all.flatMap((w) =>
      w.jobs
        .filter((j) => j.uses?.startsWith("./") && needs.has(basename(j.uses)))
        .filter((j) => j.data["secrets"] === undefined)
        .map((j) => `${w.file} ${j.id}: calls ${j.uses} without secrets`),
    );
    expect(missing).toEqual([]);
  });
});
