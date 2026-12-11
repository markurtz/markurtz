// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A git identity for every git command a test runs, its own or a script's. With none configured,
// as on the CI runner, git guesses one from the machine's hostname, and behind the egress
// firewall that lookup stalls for about 20 seconds on each command that moves a ref.

/** The identity, as the environment variables git reads before any config. */
export const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.test",
} as const;

/** Sets the identity for this process and every command it starts. */
export const useGitIdentity = (): void => {
  Object.assign(process.env, GIT_IDENTITY);
};
