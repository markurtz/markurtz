// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { DAY_S, HOUR_S, MINUTE_S } from "../../src/limits";

describe("the waits a client link is given", { tags: ["smoke"] }, () => {
  test("a minute, an hour and a day, in seconds, each longer than the last", () => {
    expect([MINUTE_S, HOUR_S, DAY_S]).toEqual([60, 3600, 86_400]);
  });
});
