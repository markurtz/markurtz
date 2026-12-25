// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { isRecord } from "../../src/guards";

describe("isRecord", { tags: ["smoke"] }, () => {
  test("takes a plain record, and nothing that only looks like an object", () => {
    expect([{}, { a: 1 }, Object.create(null)].map(isRecord)).toEqual([true, true, true]);
    expect([null, undefined, [], [{}], "a", 1, true].map(isRecord)).toEqual(
      Array.from({ length: 7 }, () => false),
    );
  });
});
