// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Intent and cadence tags: every test carries exactly one intent and at
 * most one cadence override, usually set once on its `describe`.
 *
 * @module
 */

/** Every tag a Vitest config accepts (tests/README.md says when each runs). */
export const TAGS = [
  { name: "smoke", description: "Critical paths: every run, the commit hook included" },
  { name: "sanity", description: "Main paths and expected edge cases: every pull request" },
  { name: "regression", description: "Deep cases and bug guards: main and later" },
  { name: "on_pr", description: "Runs on every pull request, whatever its intent" },
  { name: "on_main", description: "Waits for main" },
  { name: "on_nightly", description: "Waits for the nightly run" },
  { name: "on_weekly", description: "Runs only weekly" },
];

/** What a test is. */
export const INTENTS = ["smoke", "sanity", "regression"] as const;

/** When a test runs, if not when its intent says. */
export const CADENCES = ["on_pr", "on_main", "on_nightly", "on_weekly"] as const;

/** The problem with a test's tags, or nothing. */
export const tagProblem = (tags: readonly string[]): string | undefined => {
  const intents = tags.filter((t) => (INTENTS as readonly string[]).includes(t));
  const cadences = tags.filter((t) => (CADENCES as readonly string[]).includes(t));
  if (intents.length !== 1)
    return `needs exactly one intent tag (${INTENTS.join(", ")}), has ${intents.length ? intents.join(", ") : "none"}`;
  if (cadences.length > 1) return `has more than one cadence tag: ${cadences.join(", ")}`;
  return undefined;
};

/**
 * Fails a test whose tags break the rule.
 *
 * @throws Naming the test and the problem.
 */
export const checkTags = (task: { name: string; tags?: string[] }): void => {
  const problem = tagProblem([...new Set(task.tags ?? [])]);
  if (problem) throw new Error(`"${task.name}" ${problem} (tests/README.md)`);
};
