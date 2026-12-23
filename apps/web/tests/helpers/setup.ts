// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Setup for the site's unit and integration projects: what every project shares (setup-node.ts),
// DOM matchers, the page's interface strings, the sample recipes, and an empty page after each test.
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";
import { resetStrings } from "../../src/scripts/strings";
import { addClientStrings } from "./page";
export { server } from "@markurtz/testing/setup-node";

// The sample recipes the tests cook with (tests/fixtures/recipes/) join the real ones wherever the
// site reads its content folder. They never reach the site: only the tests read them.
vi.mock("../../src/lib/content/recipes", async (load) => {
  const real = await load<typeof import("../../src/lib/content/recipes")>();
  const { CONTENT_DIR } = await import("../../src/lib/content/files");
  // Relative to apps/web/, where the tests run, as the content folder is.
  const samples = "tests/fixtures/recipes";
  return {
    ...real,
    readRecipes: (
      ...[root, labels, gear, more = [], showDrafts]: Parameters<typeof real.readRecipes>
    ) =>
      real.readRecipes(
        root,
        labels,
        gear,
        root === CONTENT_DIR ? [...more, samples] : more,
        showDrafts,
      ),
  };
});

beforeEach(() => {
  resetStrings();
  if (globalThis.document) addClientStrings();
});
afterEach(() => {
  // Some test files run in node, with no document.
  globalThis.document?.body.replaceChildren();
});
