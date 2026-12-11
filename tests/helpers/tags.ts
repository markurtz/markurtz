// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Intent and cadence tags (test pass N-038, N-099): every test carries exactly one intent and at
 * most one cadence override, usually set once on its `describe`.
 *
 * @module
 */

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
