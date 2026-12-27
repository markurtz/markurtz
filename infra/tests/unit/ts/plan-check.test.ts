// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The plan check, run as its two commands run it: a change, destroy or forget nobody named fails;
// imports, additions and named ones pass, and a name the plan no longer needs is warned about.
// --changes says whether applying the plan would do anything at all.
import { captureConsole } from "@markurtz/testing/console";
import { repoFile } from "@markurtz/testing/fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { changesMain, main } from "../../../.mise/lib/plan-check";

/** The expected file, as every message names it: by its path from the repo. */
const EXPECTED_NAME = "infra/tests/fixtures/expected-changes.json";

const plan = (...changes: [string, string[]][]) => ({
  resource_changes: changes.map(([address, actions]) => ({ address, change: { actions } })),
});
const NOTHING = { change: [] as string[], destroy: [] as string[] };

/** The check on a plan: its exit code, and what it said. */
const check = (planned: unknown, expected: unknown = NOTHING) => {
  const printed = captureConsole();
  const code = main(
    typeof planned === "string" ? planned : JSON.stringify(planned),
    typeof expected === "string" ? expected : JSON.stringify(expected),
  );
  return { code, ...printed };
};

/** What the check calls a surprise in a plan, without the words every line starts with. */
const surprises = (planned: unknown, expected: unknown = NOTHING): string[] =>
  check(planned, expected)
    .error.filter((line) => line.startsWith("infra: the plan "))
    .map((line) => line.slice("infra: the plan ".length));

/** What the check warns is left over in the expected file, without the words around each. */
const leftovers = (planned: unknown, expected: unknown): string[] =>
  check(planned, expected).warn.map((line) =>
    line.replace(`infra: ${EXPECTED_NAME} `, "").replace(", but the plan doesn't: take it out", ""),
  );

/** What `--changes` prints for a plan. */
const hasChanges = (planned: unknown): string | undefined => {
  const printed = captureConsole();
  expect(changesMain(JSON.stringify(planned))).toBe(0);
  return printed.log[0];
};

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
    expect(surprises(plan(["a.x", ["no-op"]], ["a.y", ["create"]], ["a.z", ["read"]]))).toEqual([]);
    expect(surprises({})).toEqual([]);
  });

  test("a change, a destroy and a replacement are each named", () => {
    expect(
      surprises(plan(["a.x", ["update"]], ["a.y", ["delete"]], ["a.z", ["delete", "create"]])),
    ).toEqual(["would change a.x", "would destroy a.y", "would destroy a.z"]);
  });

  test("a forget, which drops a resource from the state, is named like a destroy", () => {
    expect(surprises(plan(["a.x", ["forget"]]))).toEqual(["would forget a.x"]);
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
    const failed = check(plan(["a.x", ["delete"]]));
    expect(failed.code).toBe(1);
    expect(failed.error.join("\n")).toMatch(/would destroy a\.x[\s\S]*expected-changes/);
    const passed = check(plan());
    expect(passed.code).toBe(0);
    expect(passed.log).toHaveLength(1);
    expect(passed.warn).toEqual([]);
  });

  test("warns, without failing, about a name the plan no longer needs", () => {
    const { code, warn } = check(plan(), { change: ["a.x"], destroy: [] });
    expect(code).toBe(0);
    expect(warn).toEqual([
      `infra: ${EXPECTED_NAME} names a.x to change, but the plan doesn't: take it out`,
    ]);
  });

  test("a surprise and a leftover are both said, and the surprise fails it", () => {
    const said = check(plan(["a.x", ["update"]], ["a.y", ["forget"]]), {
      change: ["a.gone"],
      destroy: ["a.left"],
    });
    expect(said.code).toBe(1);
    expect(said.error).toEqual([
      "infra: the plan would change a.x",
      "infra: the plan would forget a.y",
      `infra: if it is meant, name it in ${EXPECTED_NAME}`,
    ]);
    expect(said.warn).toEqual([
      `infra: ${EXPECTED_NAME} names a.gone to change, but the plan doesn't: take it out`,
      `infra: ${EXPECTED_NAME} names a.left to destroy, but the plan doesn't: take it out`,
    ]);
    expect(said.log).toEqual([]);
  });

  test.each([
    ["{", /^infra: the plan is not JSON: /],
    ["[]", /^infra: the plan is not a JSON object$/],
    ['{"resource_changes":{}}', /^infra: the plan's resource_changes is not a list$/],
    [
      '{"resource_changes":[{"address":"a.x","change":{"actions":"update"}}]}',
      /^infra: the plan's resource_changes\[0\] has no address or no list of actions$/,
    ],
    [
      '{"resource_changes":[{"change":{"actions":[]}}]}',
      /resource_changes\[0\] has no address or no list of actions$/,
    ],
    [
      '{"resource_changes":[{"address":"a.x"}]}',
      /resource_changes\[0\] has no address or no list of actions$/,
    ],
    ['{"resource_changes":["a.x"]}', /resource_changes\[0\] has no address or no list of actions$/],
    ['{"output_changes":[]}', /^infra: the plan's output_changes is not an object$/],
    ['{"output_changes":{"o":{}}}', /output_changes\.o has no list of actions$/],
    ['{"output_changes":{"o":null}}', /output_changes\.o has no list of actions$/],
  ])("a plan it can't read (%s) fails in one line, for both commands", (text, said) => {
    const checked = check(text);
    expect(checked.code).toBe(1);
    expect(checked.error).toHaveLength(1);
    expect(checked.error[0]).toMatch(said);
    expect(checked.log).toEqual([]);
    const printed = captureConsole();
    expect(changesMain(text)).toBe(1);
    expect(printed.error).toHaveLength(1);
    expect(printed.error[0]).toMatch(said);
    expect(printed.log).toEqual([]);
  });

  test("a plan with nothing in it, and one with idle outputs, pass", () => {
    expect(check("{}").code).toBe(0);
    const idle = { ...plan(["a.x", ["no-op"]]), output_changes: { o: { actions: ["no-op"] } } };
    expect(check(idle).code).toBe(0);
  });

  test("an expected file it can't read fails, and a destroy never passes on it", () => {
    // A string where the list goes would match any address that is a part of it.
    const loose = check(plan(["a.x", ["delete"]]), { change: [], destroy: "a.x a.y" });
    expect(loose.code).toBe(1);
    expect(loose.error).toEqual([
      `infra: ${EXPECTED_NAME}: destroy is a list of addresses, each in quotes`,
    ]);
  });
});

describe("the expected file", { tags: ["smoke"] }, () => {
  test("the real one is read, and names only addresses of this account's resources", () => {
    const text = repoFile(EXPECTED_NAME);
    // The check reads it without complaint, on a plan that leaves everything as it is.
    expect(check(plan(), text).error).toEqual([]);
    const expected = JSON.parse(text) as Record<string, string[]>;
    expect(Object.keys(expected).toSorted()).toEqual(["change", "destroy"]);
    for (const address of [...(expected["change"] ?? []), ...(expected["destroy"] ?? [])])
      expect(address).toMatch(/^cloudflare_[a-z0-9_]+\.[a-z_]+(\[".+"\])?$/);
    // It is the one the check reads when it is given none.
    captureConsole();
    expect(main(JSON.stringify(plan()))).toBe(0);
  });

  test.each([
    ["{", /expected-changes\.json is not JSON: /],
    ["null", /expected-changes\.json is not a JSON object/],
    ['{"changes":[],"destroy":[]}', /holds only change and destroy, not changes/],
    ['{"change":[]}', /destroy is a list of addresses, each in quotes/],
    ['{"change":"a.x","destroy":[]}', /change is a list of addresses, each in quotes/],
    ['{"change":[1],"destroy":[]}', /change is a list of addresses, each in quotes/],
  ])("%s is refused", (text, said) => {
    const { code, error } = check(plan(), text);
    expect(code).toBe(1);
    expect(error).toHaveLength(1);
    expect(error[0]).toMatch(said);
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

describe("--changes", { tags: ["sanity"] }, () => {
  test("a plan of no-ops and reads, or an empty one, has nothing to apply", () => {
    expect(hasChanges(plan(["a.x", ["no-op"]], ["a.y", ["read"]]))).toBe("false");
    expect(hasChanges({})).toBe("false");
    expect(hasChanges({ output_changes: { o: { actions: ["no-op"] } } })).toBe("false");
  });

  test.each([
    ["a creation", plan(["a.x", ["create"]])],
    ["a change", plan(["a.x", ["update"]])],
    ["a destroy", plan(["a.x", ["delete"]])],
    ["a replacement", plan(["a.x", ["delete", "create"]])],
    ["a replacement that makes the new one first", plan(["a.x", ["create", "delete"]])],
    ["a forget", plan(["a.x", ["forget"]])],
  ])("%s is something to apply", (_name, p) => {
    expect(hasChanges(p)).toBe("true");
  });

  test("an import is something to apply, though its action is a no-op", () => {
    const imported = {
      resource_changes: [
        { address: "a.x", change: { actions: ["no-op"], importing: { id: "1" } } },
      ],
    };
    expect(hasChanges(imported)).toBe("true");
  });

  test("a move in the state is something to apply, though its action is a no-op", () => {
    expect(hasChanges(moved("a.old"))).toBe("true");
    expect(hasChanges(moved("a.new"))).toBe("false");
    expect(hasChanges(moved())).toBe("false");
  });

  test("a changed output is something to apply", () => {
    expect(hasChanges({ output_changes: { o: { actions: ["update"] } } })).toBe("true");
  });
});
