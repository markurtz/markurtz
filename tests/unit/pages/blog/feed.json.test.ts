// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The JSON Feed (N-152).
import { describe, expect, test } from "vitest";
import { GET } from "../../../../src/pages/blog/feed.json";
import { jsonFeed } from "../../../../src/lib/machine";

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the file with its type", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("application/feed+json; charset=utf-8");
    expect(await res.text()).toBe(jsonFeed());
  });
});
