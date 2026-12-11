// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The files written at build time under names Astro would skip: _headers.
import { describe, expect, test } from "vitest";
import { GET, getStaticPaths } from "../../../src/pages/[file]";
import { headers } from "../../../src/lib/machine";

describe("GET", { tags: ["smoke"] }, () => {
  test("writes _headers, as text", async () => {
    expect(getStaticPaths()).toEqual([{ params: { file: "_headers" } }]);
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe(headers());
  });
});
