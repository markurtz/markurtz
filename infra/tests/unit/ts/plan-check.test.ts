// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The plan check: a change, destroy or forget nobody named fails; imports, additions and named
// ones pass, and a name the plan no longer needs is warned about.
// --changes says whether applying the plan would do anything at all.
import { captureConsole } from "@markurtz/testing/console";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  changesMain,
  EXPECTED_FILE,
  EXPECTED_NAME,
  expectedOf,
  hasChanges,
  leftovers,
  main,
  planOf,
  surprises,
} from "../../../.mise/lib/plan-check";

const plan = (...changes: [string, string[]][]) => ({
  resource_changes: changes.map(([address, actions]) => ({ address, change: { actions } })),
});
const NOTHING = { change: [], destroy: [] };
/** A plan whose one resource a `moved {}` block found at an earlier address, or at none. */
const moved = (before?: string) => ({
  resource_changes: [
    {
      address: "a.new",
      ...(before ? { previous_address: before } : {}),
      change: { actions: ["no-op"] },
    },
  ],
});

describe("surprises", { tags: ["smoke"] }, () => {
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

describe("main", { tags: ["smoke"] }, () => {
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
      `infra: ${EXPECTED_NAME} names a.x to change, but the plan doesn't: take it out`,
    ]);
  });

  test("a surprise and a leftover are both said, and the surprise fails it", () => {
    const printed = captureConsole();
    const named = JSON.stringify({ change: ["a.gone"], destroy: ["a.left"] });
    expect(main(JSON.stringify(plan(["a.x", ["update"]], ["a.y", ["forget"]])), named)).toBe(1);
    expect(printed.error).toEqual([
      "infra: the plan would change a.x",
      "infra: the plan would forget a.y",
      `infra: if it is meant, name it in ${EXPECTED_NAME}`,
    ]);
    expect(printed.warn).toEqual([
      `infra: ${EXPECTED_NAME} names a.gone to change, but the plan doesn't: take it out`,
      `infra: ${EXPECTED_NAME} names a.left to destroy, but the plan doesn't: take it out`,
    ]);
    expect(printed.log).toEqual([]);
  });

  test.each([
    ["{", /^infra: the plan is not JSON: /],
    ["[]", /^infra: the plan is not a JSON object$/],
    ['{"resource_changes":{}}', /^infra: the plan's resource_changes is not a list$/],
    [
      '{"resource_changes":[{"address":"a.x","change":{"actions":"update"}}]}',
      /^infra: the plan's resource_changes\[0\] has no address or no list of actions$/,
    ],
  ])("a plan it can't read (%s) fails in one line", (text, said) => {
    const printed = captureConsole();
    expect(main(text, JSON.stringify(NOTHING))).toBe(1);
    expect(changesMain(text)).toBe(1);
    expect(printed.error).toHaveLength(2);
    expect(printed.error[0]).toMatch(said);
    expect(printed.log).toEqual([]);
  });

  test("an expected file it can't read fails, and a destroy never passes on it", () => {
    const printed = captureConsole();
    // A string where the list goes would match any address that is a part of it.
    const loose = JSON.stringify({ change: [], destroy: "a.x a.y" });
    expect(main(JSON.stringify(plan(["a.x", ["delete"]])), loose)).toBe(1);
    expect(printed.error).toEqual([
      `infra: ${EXPECTED_NAME}: destroy is a list of addresses, each in quotes`,
    ]);
  });
});

describe("the expected file", { tags: ["smoke"] }, () => {
  test("the real one holds change and destroy, each a list of addresses", () => {
    const expected = expectedOf(readFileSync(EXPECTED_FILE, "utf8"));
    expect(Object.keys(expected).toSorted()).toEqual(["change", "destroy"]);
    for (const address of [...expected.change, ...expected.destroy])
      expect(address).toMatch(/^cloudflare_[a-z0-9_]+\.[a-z_]+(\[".+"\])?$/);
    expect(EXPECTED_FILE.endsWith(`/${EXPECTED_NAME}`)).toBe(true);
  });

  test.each([
    ["{", /expected-changes\.json is not JSON: /],
    ["null", /expected-changes\.json is not a JSON object/],
    ['{"changes":[],"destroy":[]}', /holds only change and destroy, not changes/],
    ['{"change":[]}', /destroy is a list of addresses, each in quotes/],
    ['{"change":"a.x","destroy":[]}', /change is a list of addresses, each in quotes/],
    ['{"change":[1],"destroy":[]}', /change is a list of addresses, each in quotes/],
  ])("%s is refused", (text, said) => {
    expect(() => expectedOf(text)).toThrow(said);
  });

  test("the command finds it from any folder", () => {
    const script = fileURLToPath(new URL("../../../.mise/lib/plan-check.ts", import.meta.url));
    const out = execFileSync(process.execPath, [script], {
      cwd: tmpdir(),
      input: JSON.stringify(plan(["a.x", ["create"]])),
      encoding: "utf8",
    });
    expect(out).toBe("infra: the plan changes and destroys nothing unexpected\n");
  });
});

describe("planOf", { tags: ["sanity"] }, () => {
  test("a plan with nothing in it, and one with changes and outputs, are read as they are", () => {
    expect(planOf("{}")).toEqual({});
    const full = { ...plan(["a.x", ["update"]]), output_changes: { o: { actions: ["no-op"] } } };
    expect(planOf(JSON.stringify(full))).toEqual(full);
  });

  test.each([
    ['{"resource_changes":[{"change":{"actions":[]}}]}', /resource_changes\[0\] has no address/],
    ['{"resource_changes":[{"address":"a.x"}]}', /resource_changes\[0\] has no address or no list/],
    ['{"resource_changes":["a.x"]}', /resource_changes\[0\] has no address or no list/],
    ['{"output_changes":[]}', /output_changes is not an object/],
    ['{"output_changes":{"o":{}}}', /output_changes\.o has no list of actions/],
    ['{"output_changes":{"o":null}}', /output_changes\.o has no list of actions/],
  ])("%s is refused", (text, said) => {
    expect(() => planOf(text)).toThrow(said);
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
    ["a replacement that makes the new one first", plan(["a.x", ["create", "delete"]])],
    ["a forget", plan(["a.x", ["forget"]])],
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

  test("a move in the state is something to apply, though its action is a no-op", () => {
    expect(hasChanges(moved("a.old"))).toBe(true);
    expect(hasChanges(moved("a.new"))).toBe(false);
    expect(hasChanges(moved())).toBe(false);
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
