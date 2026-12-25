// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// A git identity for every command a test starts.
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY, useGitIdentity } from "../../src/git-identity";
import { withEnv } from "../../src/env";

describe("useGitIdentity", { tags: ["sanity"] }, () => {
  test("sets the author and committer for this process", () => {
    const names = [
      "GIT_AUTHOR_NAME",
      "GIT_AUTHOR_EMAIL",
      "GIT_COMMITTER_NAME",
      "GIT_COMMITTER_EMAIL",
    ] as const;
    expect(Object.keys(GIT_IDENTITY).toSorted()).toEqual(names.toSorted());
    withEnv(Object.fromEntries(names.map((name) => [name, undefined])));
    useGitIdentity();
    for (const name of names) expect(process.env[name]).toBe(GIT_IDENTITY[name]);
  });
});
