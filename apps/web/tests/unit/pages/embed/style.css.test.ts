// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// embed/style.css: the embed pages' one stylesheet.
import { describe, expect, test } from "vitest";
import { GET } from "../../../../src/pages/embed/style.css";
import { EMBED_STYLE } from "../../../../src/lib/layout";

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the embed stylesheet as CSS", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await res.text()).toBe(EMBED_STYLE);
  });
});
