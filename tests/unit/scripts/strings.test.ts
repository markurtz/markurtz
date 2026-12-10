// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The scripts' words come from the page's JSON block (test pass N-053), read once.
import { describe, expect, test } from "vitest";
import { CLIENT_STRINGS_ID } from "../../../src/i18n/ui";
import { resetStrings, uiText } from "../../../src/scripts/strings";

describe("uiText", { tags: ["sanity"] }, () => {
  test("reads the page's strings and fills their slots; a missing slot is empty", () => {
    expect(uiText("copy.done")).toBe("Copied");
    expect(uiText("list.yearPart", { year: 2024 })).toBe("year 2024");
    expect(uiText("list.yearPart")).toBe("year ");
  });

  test("a page without the block, or without a key, shows the key", () => {
    document.getElementById(CLIENT_STRINGS_ID)?.remove();
    resetStrings();
    expect(uiText("copy.done")).toBe("copy.done");
  });

  test("the strings are read once, until reset", () => {
    expect(uiText("copy.done")).toBe("Copied");
    const block = document.getElementById(CLIENT_STRINGS_ID) as HTMLElement;
    block.textContent = JSON.stringify({ "copy.done": "Done" });
    expect(uiText("copy.done")).toBe("Copied");
    resetStrings();
    expect(uiText("copy.done")).toBe("Done");
  });
});
