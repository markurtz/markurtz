// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Reads a plan as JSON (`tofu show -json`) and fails when it would change or destroy something
 * nobody expects. Imports and additions are fine. `mise run //infra:test --int` runs it, in infra/, on the plan against
 * the real state. A change that is meant, such as the cut-over, is first named by its address in
 * infra/tests/fixtures/expected-changes.json, in the same pull request.
 *
 * With `--changes` it only prints `true` when the plan would do anything at all (create, change,
 * destroy, import or move a resource, or change an output) and `false` when applying it would do
 * nothing: main.yml plans on every merge and applies only on `true`.
 *
 * A plan or an expected file it can't read fails with one line that says what is wrong with it.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The addresses a plan may change or destroy: the file, wherever the command runs. */
export const EXPECTED_FILE = fileURLToPath(
  new URL("../../tests/fixtures/expected-changes.json", import.meta.url),
);

/** The same file as a message names it, from the repo's root. */
export const EXPECTED_NAME = "infra/tests/fixtures/expected-changes.json";

/**
 * Addresses that may change, and those that may go. A replacement goes (OpenTofu plans it as a
 * delete and a create), and so does a `removed {}` block's forget, which drops a resource from the
 * state without destroying it.
 */
export interface Expected {
  readonly change: readonly string[];
  readonly destroy: readonly string[];
}

/** The part of OpenTofu's plan JSON this reads. */
export interface Plan {
  readonly resource_changes?: readonly {
    readonly address: string;
    /** Where a `moved {}` block found it in the state, when that isn't its address now. */
    readonly previous_address?: string;
    readonly change: { readonly actions: readonly string[]; readonly importing?: unknown };
  }[];
  readonly output_changes?: Readonly<Record<string, { readonly actions: readonly string[] }>>;
}

/** Actions that leave the account as it is. */
const IDLE = new Set(["no-op", "read"]);

/** Whether a value is a list of text. */
const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** Whether a value is an object with keys, not a list. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** JSON text as a value, or an error that names what it was. */
const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${what} is not JSON: ${(error as Error).message}`, { cause: error });
  }
};

/**
 * The plan in `tofu show -json`'s text.
 *
 * @throws When the text is no JSON object, or a change in it has no address or actions.
 */
export const planOf = (text: string): Plan => {
  const what = "the plan";
  const plan = parsed(text, what);
  if (!isRecord(plan)) throw new Error(`${what} is not a JSON object`);
  const { resource_changes: changes = [], output_changes: outputs = {} } = plan;
  if (!Array.isArray(changes)) throw new Error(`${what}'s resource_changes is not a list`);
  for (const [i, entry] of changes.entries()) {
    const change = isRecord(entry) ? entry["change"] : undefined;
    if (
      !isRecord(entry) ||
      typeof entry["address"] !== "string" ||
      !isRecord(change) ||
      !isTexts(change["actions"])
    )
      throw new Error(`${what}'s resource_changes[${i}] has no address or no list of actions`);
  }
  if (!isRecord(outputs)) throw new Error(`${what}'s output_changes is not an object`);
  for (const [name, output] of Object.entries(outputs))
    if (!isRecord(output) || !isTexts(output["actions"]))
      throw new Error(`${what}'s output_changes.${name} has no list of actions`);
  return plan as Plan;
};

/**
 * The expected addresses in the expected file's text.
 *
 * @throws When it is anything but `change` and `destroy`, each a list of addresses.
 */
export const expectedOf = (text: string): Expected => {
  const expected = parsed(text, EXPECTED_NAME);
  if (!isRecord(expected)) throw new Error(`${EXPECTED_NAME} is not a JSON object`);
  const extra = Object.keys(expected).filter((key) => key !== "change" && key !== "destroy");
  if (extra.length > 0)
    throw new Error(`${EXPECTED_NAME} holds only change and destroy, not ${extra.join(", ")}`);
  for (const key of ["change", "destroy"])
    if (!isTexts(expected[key]))
      throw new Error(`${EXPECTED_NAME}: ${key} is a list of addresses, each in quotes`);
  return expected as unknown as Expected;
};

/**
 * Whether applying the plan would do anything: a resource created, changed, destroyed, imported
 * or moved in the state, or an output changed. A move's action is a no-op, so its earlier address
 * is what tells it.
 */
export const hasChanges = (plan: Plan): boolean =>
  (plan.resource_changes ?? []).some(
    ({ address, previous_address: before, change }) =>
      change.importing != null ||
      (before != null && before !== address) ||
      change.actions.some((a) => !IDLE.has(a)),
  ) ||
  Object.values(plan.output_changes ?? {}).some(({ actions }) => actions.some((a) => !IDLE.has(a)));

/** Runs a command's work, and turns what it throws into one line and a failed exit. */
const reported = (work: () => number): number => {
  try {
    return work();
  } catch (error) {
    console.error(`infra: ${(error as Error).message}`);
    return 1;
  }
};

/** Prints `true` when the plan would do anything, else `false`. Returns the exit code. */
export const changesMain = (text: string = readFileSync(0, "utf8")): number =>
  reported(() => {
    console.log(String(hasChanges(planOf(text))));
    return 0;
  });

/** One line for each change, destroy or forget in the plan that isn't expected. */
export const surprises = (plan: Plan, expected: Expected): string[] => {
  const found: string[] = [];
  for (const { address, change } of plan.resource_changes ?? []) {
    if (change.actions.includes("update") && !expected.change.includes(address))
      found.push(`would change ${address}`);
    if (change.actions.includes("delete") && !expected.destroy.includes(address))
      found.push(`would destroy ${address}`);
    if (change.actions.includes("forget") && !expected.destroy.includes(address))
      found.push(`would forget ${address}`);
  }
  return found;
};

/**
 * The expected addresses the plan no longer changes or destroys: left over from a change that has
 * been applied, each one a hole a later surprise could slip through.
 */
export const leftovers = (plan: Plan, expected: Expected): string[] => {
  const planned = (actions: readonly string[]): Set<string> =>
    new Set(
      (plan.resource_changes ?? [])
        .filter(({ change }) => change.actions.some((a) => actions.includes(a)))
        .map(({ address }) => address),
    );
  const changed = planned(["update"]);
  const gone = planned(["delete", "forget"]);
  return [
    ...expected.change.filter((a) => !changed.has(a)).map((a) => `names ${a} to change`),
    ...expected.destroy.filter((a) => !gone.has(a)).map((a) => `names ${a} to destroy`),
  ];
};

/** Prints each surprise. Returns the exit code. */
export const main = (
  text: string = readFileSync(0, "utf8"),
  expected: string = readFileSync(EXPECTED_FILE, "utf8"),
): number =>
  reported(() => {
    const planned = planOf(text);
    const named = expectedOf(expected);
    const found = surprises(planned, named);
    for (const line of found) console.error(`infra: the plan ${line}`);
    if (found.length) console.error(`infra: if it is meant, name it in ${EXPECTED_NAME}`);
    else console.log("infra: the plan changes and destroys nothing unexpected");
    // Only a warning: the plan after an apply no longer has the change, until the file is cleared.
    for (const line of leftovers(planned, named))
      console.warn(`infra: ${EXPECTED_NAME} ${line}, but the plan doesn't: take it out`);
    return found.length ? 1 : 0;
  });

/* v8 ignore if -- runs only as a command, on a real plan */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = process.argv.includes("--changes") ? changesMain() : main();
