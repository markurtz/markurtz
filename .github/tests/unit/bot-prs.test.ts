// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// GitHub refuses a pull request opened with the built-in token unless the repository lets Actions
// create pull requests, a setting no fake API in the other tests can stand in for. Any step that
// opens one with the built-in token, itself or through a script, needs the setting on.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { describe, expect, test } from "vitest";
import { allSteps, codeOf, type Step } from "../helpers/workflows";

const SCRIPTS = ".github/scripts";
/** Opening a pull request: `gh pr create` in a step, or its argument list in a script. */
const OPENS_IN_STEP = /\bgh\s+pr\s+create\b/;
const OPENS_IN_SCRIPT = /["']pr["'],\s*\[?\s*["']create["']|\bgh pr create\b/;
const BUILT_IN_TOKEN = /\$\{\{\s*(?:github\.token|secrets\.GITHUB_TOKEN)\s*\}\}/;

/** The scripts that open pull requests. */
const opening = (): string[] =>
  readdirSync(SCRIPTS)
    .filter((file) => /\.m?js$/.test(file))
    .map((file) => join(SCRIPTS, file))
    .filter((file) => OPENS_IN_SCRIPT.test(readFileSync(file, "utf8")));

/** Whether a step opens a pull request with the built-in token. */
const opensWithBuiltInToken = (step: Step, scripts: readonly string[]): boolean => {
  const code = codeOf(step) ?? "";
  const opens = OPENS_IN_STEP.test(code) || scripts.some((script) => code.includes(script));
  const token = ["GH_TOKEN", "GITHUB_TOKEN"].some((name) =>
    BUILT_IN_TOKEN.test(String(step.env[name] ?? "")),
  );
  return opens && token;
};

describe("pull requests the workflows open", { tags: ["smoke"] }, () => {
  test("the release script is found opening them, so the rule below checks something", () => {
    expect(opening()).toContain(".github/scripts/release.mjs");
  });

  test("Actions may create pull requests when a step opens one with the built-in token", () => {
    const scripts = opening();
    const steps = allSteps().filter((step) => opensWithBuiltInToken(step, scripts));
    expect(steps.map((step) => `${step.file}:${step.line}`)).not.toEqual([]);
    const settings = parse(readFileSync(".github/settings.toml", "utf8")) as {
      actions: { workflow: { can_approve_pull_request_reviews: boolean } };
    };
    // GitHub's one switch, "Allow GitHub Actions to create and approve pull requests", is this
    // key in its API: there is none for creating alone.
    expect(settings.actions.workflow.can_approve_pull_request_reviews).toBe(true);
  });
});
