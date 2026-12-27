// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A pull request the release workflow opens with the built-in token starts no run, so the
// release script starts each workflow that makes a required check: every required check in
// .github/settings.toml is a job of one of those workflows, each can be dispatched, and the
// script starts all of them.
import { readFileSync } from "node:fs";
import { parse } from "smol-toml";
import { describe, expect, test } from "vitest";
import { workflows } from "../helpers/workflows";

/** The workflows the release script starts for its pull request (release.test.ts checks it does). */
const STARTED = ["pr.yml", "pr-hygiene.yml"];

/** Every required status check the rulesets name. */
const requiredChecks = (): string[] => {
  const settings = parse(readFileSync(".github/settings.toml", "utf8")) as Record<string, unknown>;
  const found = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value))
        if (key === "required_status_checks" && Array.isArray(inner))
          inner.forEach((c) => found.add(String(c)));
        else walk(inner);
  };
  walk(settings);
  return [...found];
};

describe("bot pull requests start every required check", { tags: ["smoke"] }, () => {
  const all = workflows();
  const checks = requiredChecks();

  test("the rulesets require checks", () => {
    expect(checks.length).toBeGreaterThan(0);
  });

  test.each(checks)("%s comes from a workflow the release script starts", (check) => {
    const from = all
      .filter((w) => w.jobs.some((j) => j.name === check))
      .map((w) => w.file.split("/").pop());
    expect(from.length).toBeGreaterThan(0);
    expect(from.filter((file) => !STARTED.includes(file as string))).toEqual([]);
  });

  test.each(STARTED)("%s can be dispatched", (file) => {
    const w = all.find((x) => x.file.endsWith(`/${file}`));
    expect(w && "workflow_dispatch" in w.on).toBe(true);
  });
});
