// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for the unit and integration projects: DOM matchers, the tag rule, the page's interface
// strings, an empty page after each test and the MSW server.
import "@testing-library/jest-dom/vitest";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { resetStrings } from "../../src/scripts/strings";
import { addClientStrings } from "./page";
import { checkTags } from "./tags";

/** Request handlers shared by every test; a test adds its own with server.use(). */
export const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach((ctx) => {
  checkTags(ctx.task);
  resetStrings();
  if (globalThis.document) addClientStrings();
});
afterEach(() => {
  // Some test files run in node, with no document.
  globalThis.document?.body.replaceChildren();
  server.resetHandlers();
});
afterAll(() => server.close());
