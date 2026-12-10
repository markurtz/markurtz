// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every enhancement runs once, and a page with none of their markup throws nothing
// (client-scripts map row 1).
import { describe, expect, test } from "vitest";
import { initSite } from "../../../src/scripts/site";

describe("initSite", { tags: ["smoke"] }, () => {
  test("a page with none of the enhancements' markup throws nothing", () => {
    document.body.innerHTML = "<main><p>Just words.</p></main>";
    expect(() => initSite()).not.toThrow();
  });
});
