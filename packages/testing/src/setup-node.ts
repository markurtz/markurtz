// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup every Vitest project shares, with or without a page: the tag rule, the MSW server and a
// git identity. The site's own setup (setup.ts) adds the page's. End-to-end tests, which reach the
// real network, use setup-live.ts instead.
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { useGitIdentity } from "./git-identity.ts";
import { checkTags } from "./tags.ts";

/** Request handlers shared by every test; a test adds its own with server.use(). */
export const server = setupServer();

beforeAll(() => {
  // Set once the run starts, not when this file is imported.
  useGitIdentity();
  server.listen({ onUnhandledFrame: "error" });
});
beforeEach((ctx) => checkTags(ctx.task));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
