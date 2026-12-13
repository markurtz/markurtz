// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// withEnv: variables set or cleared for one test, and put back after it.
import { describe, expect, test } from "vitest";
import { withEnv } from "../../src/env";

describe("withEnv", { tags: ["sanity"] }, () => {
  test("sets and clears variables for the test", () => {
    process.env["TESTING_KEEP"] = "before";
    withEnv({ TESTING_SET: "on", TESTING_KEEP: undefined });
    expect(process.env["TESTING_SET"]).toBe("on");
    expect(process.env["TESTING_KEEP"]).toBeUndefined();
  });

  test("puts them back once the test before it ends", () => {
    expect(process.env["TESTING_SET"]).toBeUndefined();
    expect(process.env["TESTING_KEEP"]).toBe("before");
    delete process.env["TESTING_KEEP"];
  });
});
