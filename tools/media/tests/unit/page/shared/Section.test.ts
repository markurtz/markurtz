// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A folding section: open until folded, remembered in the store, with a summary and actions.
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { Section } from "../../../../src/page/shared/Section.tsx";
import { StoreProvider } from "../../../../src/page/store/store.ts";
import { testStore, tidyPage } from "../../../helpers/page.ts";

afterEach(tidyPage);

describe("a section", { tags: ["smoke"] }, () => {
  test("folds and opens from its heading, and the store remembers it", () => {
    const store = testStore();
    render(
      createElement(
        StoreProvider,
        { store },
        createElement(
          Section,
          {
            id: "album.folders",
            title: "Folders",
            summary: 2,
            actions: createElement("button", {}, "Add"),
          },
          createElement("p", {}, "inside"),
        ),
        createElement(Section, { id: "plain", title: "Plain" }),
      ),
    );
    const toggle = screen.getByRole("button", { name: "Folders 2" });
    expect(toggle.getAttribute("aria-controls")).toBe("fold-album-folders");
    expect(screen.getByText("inside").parentElement?.hidden).toBe(false);
    fireEvent.click(toggle);
    expect(store.get().folded).toEqual({ "album.folders": true });
    expect(screen.getByText("inside").parentElement?.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Plain" }).querySelector(".fold-summary")).toBeNull();
  });
});
