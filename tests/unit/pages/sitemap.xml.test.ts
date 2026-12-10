// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// sitemap.xml (N-152): the machine module's sitemap, as XML.
import { describe, expect, test } from "vitest";
import { GET } from "../../../src/pages/sitemap.xml";
import { sitemap } from "../../../src/lib/machine";

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the file with its type", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(await res.text()).toBe(sitemap());
  });
});
