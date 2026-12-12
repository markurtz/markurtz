// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// A git identity for every command a test starts.
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY, useGitIdentity } from "../../src/git-identity";
import { withEnv } from "../../src/env";

describe("useGitIdentity", { tags: ["sanity"] }, () => {
  test("sets the author and committer for this process", () => {
    withEnv({ GIT_AUTHOR_NAME: undefined, GIT_COMMITTER_EMAIL: undefined });
    useGitIdentity();
    expect(process.env["GIT_AUTHOR_NAME"]).toBe(GIT_IDENTITY.GIT_AUTHOR_NAME);
    expect(process.env["GIT_COMMITTER_EMAIL"]).toBe(GIT_IDENTITY.GIT_COMMITTER_EMAIL);
  });
});
