// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The scripts' words come from the page's JSON block, read once.
import { describe, expect, test } from "vitest";
import { CLIENT_STRINGS_ID } from "../../../src/i18n/ui";
import { uiText } from "../../../src/scripts/strings";

describe("uiText", { tags: ["sanity"] }, () => {
  test("reads the page's strings and fills their slots; a missing slot is empty", () => {
    expect(uiText("copy.done")).toBe("Copied");
    expect(uiText("filter.remove", { name: "Rust" })).toBe("Remove filter Rust");
    expect(uiText("filter.remove")).toBe("Remove filter ");
  });

  test("a page without the block, or without a key, shows the key", () => {
    document.getElementById(CLIENT_STRINGS_ID)?.remove();
    expect(uiText("copy.done")).toBe("copy.done");
  });

  test("the strings are read once from a page, and again from the page a tab band brings in", () => {
    expect(uiText("copy.done")).toBe("Copied");
    const block = document.getElementById(CLIENT_STRINGS_ID) as HTMLElement;
    block.textContent = JSON.stringify({ "copy.done": "Done" });
    expect(uiText("copy.done")).toBe("Copied");
    const next = document.createElement("script");
    next.type = "application/json";
    next.id = CLIENT_STRINGS_ID;
    next.textContent = JSON.stringify({ "copy.done": "Done" });
    block.replaceWith(next);
    expect(uiText("copy.done")).toBe("Done");
  });
});
