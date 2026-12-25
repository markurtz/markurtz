// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live setup, for end-to-end tests: git has an identity, and the tag rule runs before each
// test. It starts no fake network. These tests run in the unit project, under the fake network
// (setup-node.ts), so what the live setup brings in is checked by reading it, not by a request.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY } from "../../src/git-identity";
import { useLiveSetup } from "../../src/setup-live";

/** A source file of this package, and the modules it imports. */
const read = (name: string) => readFileSync(new URL(`../../src/${name}`, import.meta.url), "utf8");
const imports = (source: string) => [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);

describe("setup-live", { tags: ["sanity"] }, () => {
  test("git has the test identity", () => {
    expect(useLiveSetup).toBeTypeOf("function");
    expect(process.env["GIT_AUTHOR_EMAIL"]).toBe(GIT_IDENTITY.GIT_AUTHOR_EMAIL);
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
