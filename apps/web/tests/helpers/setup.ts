// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for the site's unit and integration projects: what every project shares (setup-node.ts),
// DOM matchers, the page's interface strings, and an empty page after each test.
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach } from "vitest";
import { resetStrings } from "../../src/scripts/strings";
import { addClientStrings } from "./page";
export { server } from "../../../../tests/helpers/setup-node";

beforeEach(() => {
  resetStrings();
  if (globalThis.document) addClientStrings();
});
afterEach(() => {
  // Some test files run in node, with no document.
  globalThis.document?.body.replaceChildren();
});
