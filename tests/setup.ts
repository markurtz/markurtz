// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Shared test setup: DOM matchers, an empty page after each test and the MSW server.
import "@testing-library/jest-dom/vitest";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";

/** Request handlers shared by every test; a test adds its own with server.use(). */
export const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  // Some test files run in node, with no document.
  globalThis.document?.body.replaceChildren();
  server.resetHandlers();
});
afterAll(() => server.close());
