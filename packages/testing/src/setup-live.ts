// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for tests that reach the real network, such as end-to-end tests against R2 or a deployed
// Worker: the tag rule and a git identity, but no fake network. setup-node.ts adds the fake one
// for every other test.
import { beforeEach } from "vitest";
import { useGitIdentity } from "./git-identity.ts";
import { checkTags } from "./tags.ts";

/** Gives git the test identity and checks each test's tags: what every test's setup does. */
export const useLiveSetup = (): void => {
  useGitIdentity();
  beforeEach((ctx) => checkTags(ctx.task));
};

useLiveSetup();
