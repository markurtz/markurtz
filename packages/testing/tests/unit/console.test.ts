// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// captureConsole: what a command prints goes to the test, not the terminal, until the test ends.
import { describe, expect, test } from "vitest";
import { captureConsole } from "../../src/console";

describe("captureConsole", { tags: ["sanity"] }, () => {
  test("keeps each call by level, its arguments joined", () => {
    const printed = captureConsole();
    console.log("a", 1);
    console.error("b");
    console.warn("c", true);
    expect(printed).toEqual({ log: ["a 1"], error: ["b"], warn: ["c true"] });
  });
});
