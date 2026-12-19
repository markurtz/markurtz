// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The plan check: a change, destroy or forget nobody named fails; imports, additions and named
// ones pass, and a name the plan no longer needs is warned about.
// --changes says whether applying the plan would do anything at all.
import { captureConsole } from "@markurtz/testing/console";
import { describe, expect, test } from "vitest";
import { changesMain, hasChanges, leftovers, main, surprises } from "../../../.mise/lib/plan-check";

const plan = (...changes: [string, string[]][]) => ({
  resource_changes: changes.map(([address, actions]) => ({ address, change: { actions } })),
});
const NOTHING = { change: [], destroy: [] };

describe("surprises", { tags: ["sanity"] }, () => {
  test("additions, imports and reads are fine", () => {
    expect(
      surprises(plan(["a.x", ["no-op"]], ["a.y", ["create"]], ["a.z", ["read"]]), NOTHING),
    ).toEqual([]);
    expect(surprises({}, NOTHING)).toEqual([]);
  });

  test("a change, a destroy and a replacement are each named", () => {
    expect(
      surprises(
        plan(["a.x", ["update"]], ["a.y", ["delete"]], ["a.z", ["delete", "create"]]),
        NOTHING,
      ),
    ).toEqual(["would change a.x", "would destroy a.y", "would destroy a.z"]);
  });

  test("a forget, which drops a resource from the state, is named like a destroy", () => {
    expect(surprises(plan(["a.x", ["forget"]]), NOTHING)).toEqual(["would forget a.x"]);
    expect(surprises(plan(["a.x", ["forget"]]), { change: [], destroy: ["a.x"] })).toEqual([]);
  });

  test("what is expected passes, and only for what it was named for", () => {
    const changes = plan(["a.x", ["update"]], ["a.y", ["delete"]]);
    expect(surprises(changes, { change: ["a.x"], destroy: ["a.y"] })).toEqual([]);
    expect(surprises(changes, { change: ["a.y"], destroy: ["a.x"] })).toHaveLength(2);
  });
});

describe("leftovers", { tags: ["sanity"] }, () => {
  test("names what the expected list holds that the plan no longer does", () => {
    const changes = plan(["a.x", ["update"]], ["a.y", ["forget"]], ["a.z", ["delete", "create"]]);
    expect(leftovers(changes, { change: ["a.x"], destroy: ["a.y", "a.z"] })).toEqual([]);
    expect(leftovers(plan(), { change: ["a.x"], destroy: ["a.y"] })).toEqual([
      "names a.x to change",
      "names a.y to destroy",
    ]);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("fails on a surprise and says where to name it", () => {
    const printed = captureConsole();
    expect(main(JSON.stringify(plan(["a.x", ["delete"]])), JSON.stringify(NOTHING))).toBe(1);
    expect(printed.error.join("\n")).toMatch(/would destroy a\.x[\s\S]*expected-changes/);
    expect(main(JSON.stringify(plan()), JSON.stringify(NOTHING))).toBe(0);
    expect(printed.log).toHaveLength(1);
    expect(printed.warn).toEqual([]);
  });

  test("warns, without failing, about a name the plan no longer needs", () => {
    const printed = captureConsole();
    expect(main(JSON.stringify(plan()), JSON.stringify({ change: ["a.x"], destroy: [] }))).toBe(0);
    expect(printed.warn).toEqual([
      "infra: tests/fixtures/expected-changes.json names a.x to change, but the plan doesn't: take it out",
    ]);
  });
});

describe("hasChanges", { tags: ["sanity"] }, () => {
  test("a plan of no-ops and reads, or an empty one, has nothing to apply", () => {
    expect(hasChanges(plan(["a.x", ["no-op"]], ["a.y", ["read"]]))).toBe(false);
    expect(hasChanges({})).toBe(false);
    expect(hasChanges({ output_changes: { o: { actions: ["no-op"] } } })).toBe(false);
  });

  test.each([
    ["a creation", plan(["a.x", ["create"]])],
    ["a change", plan(["a.x", ["update"]])],
    ["a destroy", plan(["a.x", ["delete"]])],
    ["a replacement", plan(["a.x", ["delete", "create"]])],
  ])("%s is something to apply", (_name, p) => {
    expect(hasChanges(p)).toBe(true);
  });

  test("an import is something to apply, though its action is a no-op", () => {
    const imported = {
      resource_changes: [
        { address: "a.x", change: { actions: ["no-op"], importing: { id: "1" } } },
      ],
    };
    expect(hasChanges(imported)).toBe(true);
  });

  test("a changed output is something to apply", () => {
    expect(hasChanges({ output_changes: { o: { actions: ["update"] } } })).toBe(true);
  });
});

describe("changesMain", { tags: ["sanity"] }, () => {
  test("prints true or false for the workflow to read", () => {
    const printed = captureConsole();
    expect(changesMain(JSON.stringify(plan(["a.x", ["create"]])))).toBe(0);
    expect(changesMain(JSON.stringify(plan(["a.x", ["no-op"]])))).toBe(0);
    expect(printed.log).toEqual(["true", "false"]);
  });
});
