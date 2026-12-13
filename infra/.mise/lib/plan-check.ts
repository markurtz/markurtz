// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads a plan as JSON (`tofu show -json`) and fails when it would change or destroy something
 * nobody expects. Imports and additions are fine. `mise run //infra:test --int` runs it, in infra/, on the plan against
 * the real state. A change that is meant, such as the cut-over, is first named by its address in
 * infra/tests/fixtures/expected-changes.json, in the same pull request.
 *
 * With `--changes` it only prints `true` when the plan would do anything at all (create, change,
 * destroy or import a resource, or change an output) and `false` when applying it would do
 * nothing: main.yml plans on every merge and applies only on `true`.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The addresses a plan may change or destroy. */
export const EXPECTED_FILE = "tests/fixtures/expected-changes.json";

/** Addresses that may change, and those that may go. A replacement is both. */
export interface Expected {
  readonly change: readonly string[];
  readonly destroy: readonly string[];
}

/** The part of OpenTofu's plan JSON this reads. */
export interface Plan {
  readonly resource_changes?: readonly {
    readonly address: string;
    readonly change: { readonly actions: readonly string[]; readonly importing?: unknown };
  }[];
  readonly output_changes?: Readonly<Record<string, { readonly actions: readonly string[] }>>;
}

/** Actions that leave the account as it is. */
const IDLE = new Set(["no-op", "read"]);

/** Whether applying the plan would do anything: a resource created, changed, destroyed or imported, or an output changed. */
export const hasChanges = (plan: Plan): boolean =>
  (plan.resource_changes ?? []).some(
    ({ change }) => change.importing != null || change.actions.some((a) => !IDLE.has(a)),
  ) ||
  Object.values(plan.output_changes ?? {}).some(({ actions }) => actions.some((a) => !IDLE.has(a)));

/** Prints `true` when the plan would do anything, else `false`. Returns the exit code. */
export const changesMain = (text: string = readFileSync(0, "utf8")): number => {
  console.log(String(hasChanges(JSON.parse(text) as Plan)));
  return 0;
};

/** One line for each change or destroy in the plan that isn't expected. */
export const surprises = (plan: Plan, expected: Expected): string[] => {
  const found: string[] = [];
  for (const { address, change } of plan.resource_changes ?? []) {
    if (change.actions.includes("update") && !expected.change.includes(address))
      found.push(`would change ${address}`);
    if (change.actions.includes("delete") && !expected.destroy.includes(address))
      found.push(`would destroy ${address}`);
  }
  return found;
};

/** Prints each surprise. Returns the exit code. */
export const main = (
  text: string = readFileSync(0, "utf8"),
  expected: string = readFileSync(EXPECTED_FILE, "utf8"),
): number => {
  const found = surprises(JSON.parse(text) as Plan, JSON.parse(expected) as Expected);
  for (const line of found) console.error(`infra: the plan ${line}`);
  if (found.length) console.error(`infra: if it is meant, name it in ${EXPECTED_FILE}`);
  else console.log("infra: the plan changes and destroys nothing unexpected");
  return found.length ? 1 : 0;
};

/* v8 ignore if -- runs only as a command, on a real plan */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = process.argv.includes("--changes") ? changesMain() : main();
