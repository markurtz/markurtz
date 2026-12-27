// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The country outlines the client portal's map asks for: the site's own, as JSON.
import { describe, expect, test } from "vitest";
import outlines from "../../../../../src/assets/map/countries.json";
import { GET } from "../../../../../src/pages/studio/clients/countries.json";

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the site's country outlines as JSON", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.text()).toBe(JSON.stringify(outlines));
  });
});
