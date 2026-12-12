// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The plan check: a change or destroy nobody named fails; imports, additions and named ones pass.
import { describe, expect, test, vi } from "vitest";
import { main, surprises } from "../../../../../.mise/tasks/infra/lib/plan-check";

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

  test("what is expected passes, and only for what it was named for", () => {
    const changes = plan(["a.x", ["update"]], ["a.y", ["delete"]]);
    expect(surprises(changes, { change: ["a.x"], destroy: ["a.y"] })).toEqual([]);
    expect(surprises(changes, { change: ["a.y"], destroy: ["a.x"] })).toHaveLength(2);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("fails on a surprise and says where to name it", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(main(JSON.stringify(plan(["a.x", ["delete"]])), JSON.stringify(NOTHING))).toBe(1);
    expect(error.mock.calls.flat().join("\n")).toMatch(/would destroy a\.x[\s\S]*expected-changes/);
    expect(main(JSON.stringify(plan()), JSON.stringify(NOTHING))).toBe(0);
    expect(log).toHaveBeenCalledOnce();
  });
});
