// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live setup, for end-to-end tests: git has an identity, and the tag rule runs before each
// test. It starts no fake network. These tests run in the unit project, under the fake network
// (setup-node.ts), so what the live setup brings in is checked by reading it, not by a request.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import { withEnv } from "../../src/env";
import { GIT_IDENTITY } from "../../src/git-identity";

/** A source file of this package, and the modules it imports. */
const read = (name: string) => readFileSync(new URL(`../../src/${name}`, import.meta.url), "utf8");
const imports = (source: string) => [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);

/** The hooks the setup registers, caught instead of joining this file's own. */
const hooks = {
  all: [] as (() => void)[],
  each: [] as ((ctx: { task: { name: string; tags?: string[] } }) => void)[],
};

describe("setup-live", { tags: ["sanity"] }, () => {
  test("git gets the test identity before a file's tests, and each test's tags are checked", async () => {
    vi.doMock("vitest", async (original) => ({
      ...(await original<typeof import("vitest")>()),
      beforeAll: (fn: () => void) => hooks.all.push(fn),
      beforeEach: (fn: (typeof hooks.each)[number]) => hooks.each.push(fn),
    }));
    vi.resetModules();
    await import("../../src/setup-live");
    vi.doUnmock("vitest");
    expect([hooks.all.length, hooks.each.length]).toEqual([1, 1]);

    // setup-node.ts has already set the identity here, so it is taken away first.
    withEnv(Object.fromEntries(Object.keys(GIT_IDENTITY).map((name) => [name, undefined])));
    expect(process.env["GIT_AUTHOR_EMAIL"]).toBeUndefined();
    hooks.all[0]?.();
    expect(process.env).toMatchObject(GIT_IDENTITY);

    const check = hooks.each[0];
    expect(() => check?.({ task: { name: "tagged", tags: ["sanity"] } })).not.toThrow();
    expect(() => check?.({ task: { name: "bare" } })).toThrow(
      /"bare" needs exactly one intent tag/,
    );
  });

  test("it brings in no fake network, nor anything that does", () => {
    const live = imports(read("setup-live.ts"));
    expect(live.toSorted()).toEqual(["./git-identity.ts", "./tags.ts", "vitest"]);
    const all = [...live, ...imports(read("git-identity.ts")), ...imports(read("tags.ts"))];
    expect(all.filter((from) => /msw|setup-node/.test(from ?? ""))).toEqual([]);
  });

  test("every module here names the files it imports in full, so Node loads it with no bundler", () => {
    const files = readdirSync(new URL("../../src/", import.meta.url));
    const bare = files.flatMap((name) =>
      imports(read(name))
        .filter((from) => from?.startsWith(".") && !from.endsWith(".ts"))
        .map((from) => `${name}: ${from}`),
    );
    expect(bare).toEqual([]);
    // Node itself loads one that Vitest would otherwise have resolved for it.
    const loaded = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", 'await import("./src/git-identity.ts"); console.log("ok")'],
      { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8" },
    );
    expect(loaded.trim()).toBe("ok");
  });
});
