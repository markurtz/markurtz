// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Git with no identity configured, as on the CI runner, guesses one from the hostname on every
// command that moves a ref, and behind the egress firewall that lookup stalls for about 20
// seconds. Every script that moves a ref gives git an identity, and so does every test.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY } from "../../helpers/git-identity";

/** Where the scripts that run git live. */
const SCRIPT_DIRS = [".github/scripts", ".config/mise/tasks"];
const SCRIPT = /\.(?:[cm]?[jt]s)$/;
/** A git command that writes a commit or a reflog entry, as a script passes it (`tag --list` reads). */
const MOVES_A_REF =
  /["'`](?:init|commit|reset|switch|checkout|merge|rebase|cherry-pick|tag(?!["'`],\s*["'`]--list))["'`]/;
/** What gives git an identity: the environment variables, or the repo's own config. */
const IDENTITY = /GIT_COMMITTER_EMAIL|user\.email/;

/** Every script file under the script folders. */
const scripts = (): string[] => {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (SCRIPT.test(entry.name)) found.push(path);
    }
  };
  for (const dir of SCRIPT_DIRS) walk(dir);
  return found;
};

describe("git identity", { tags: ["smoke"] }, () => {
  test("every script that runs git and moves a ref gives git an identity", () => {
    const missing = scripts().filter((file) => {
      const text = readFileSync(file, "utf8");
      return /\bgit\b/.test(text) && MOVES_A_REF.test(text) && !IDENTITY.test(text);
    });
    expect(missing).toEqual([]);
  });

  test("the scripts that move refs are found, so the rule above checks something", () => {
    const moving = scripts().filter((file) => MOVES_A_REF.test(readFileSync(file, "utf8")));
    expect(moving).toEqual(
      expect.arrayContaining([".github/scripts/release.mjs", ".config/mise/tasks/repo/lib/act.ts"]),
    );
  });

  test("every test's git, and every command a test starts, has the test identity", () => {
    const ident = execFileSync("git", ["var", "GIT_COMMITTER_IDENT"], { encoding: "utf8" });
    expect(ident).toContain(`<${GIT_IDENTITY.GIT_COMMITTER_EMAIL}>`);
  });
});
