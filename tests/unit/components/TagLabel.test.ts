// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A label with an icon before or after its words.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("TagLabel", { tags: ["sanity"] }, () => {
  test.each([
    [{ text: "Talk", lead: "mic" }, 1],
    [{ text: "Talk", trail: "arrow-right" }, 1],
    [{ text: "Talk" }, 0],
  ])("%o has %i icon", async (tag, icons) => {
    const body = await mountSample("TagLabel.astro", { tag });
    expect(body.querySelectorAll("svg")).toHaveLength(icons);
    expect(body.textContent?.trim()).toBe("Talk");
  });
});
