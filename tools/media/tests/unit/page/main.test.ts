// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The page's start: the app in its query cache, in index.html's #root.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { fakeBrowser, libraryRoutes, tidyPage } from "../../helpers/page.ts";

afterEach(() => {
  cleanup();
  tidyPage();
  document.body.replaceChildren();
});

describe("the page", { tags: ["smoke"] }, () => {
  test("starts the app in #root", async () => {
    fakeBrowser(libraryRoutes());
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    await import("../../../src/page/main.tsx");
    expect(await screen.findByText("Pick a folder of the library.")).toBeTruthy();
  });
});
