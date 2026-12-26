// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// captureConsole: what a command prints goes to the test, not the terminal, until the test ends.
import { describe, expect, test } from "vitest";
import { captureConsole } from "../../src/console";

/** What console's three levels were before any test here captured them. */
const REAL = { log: console.log, error: console.error, warn: console.warn };

describe("captureConsole", { tags: ["sanity"] }, () => {
  test("keeps each call by level, its arguments joined", () => {
    const printed = captureConsole();
    console.log("a", 1);
    console.error("b");
    console.warn("c", true);
    expect(printed).toEqual({ log: ["a 1"], error: ["b"], warn: ["c true"] });
    expect(console.log).not.toBe(REAL.log);
  });

  // Runs after the test above: what it captured is the console's own again.
  test("gives the console back when its test finishes", () => {
    expect({ log: console.log, error: console.error, warn: console.warn }).toEqual(REAL);
  });
});
