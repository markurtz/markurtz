// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// withEnv: variables set or cleared for one test, and put back after it.
import { describe, expect, onTestFinished, test } from "vitest";
import { withEnv } from "../../src/env";

describe("withEnv", { tags: ["sanity"] }, () => {
  test("sets and clears variables for the test, and puts them back once it ends", () => {
    process.env["TESTING_KEEP"] = "before";
    // Registered first, so it runs after withEnv's own clean-up: finished hooks run last-in first.
    let after: (string | undefined)[] = [];
    onTestFinished(() => {
      after = [process.env["TESTING_SET"], process.env["TESTING_KEEP"]];
      delete process.env["TESTING_KEEP"];
      expect(after).toEqual([undefined, "before"]);
    });
    withEnv({ TESTING_SET: "on", TESTING_KEEP: undefined });
    expect(process.env["TESTING_SET"]).toBe("on");
    expect(process.env["TESTING_KEEP"]).toBeUndefined();
  });
});
