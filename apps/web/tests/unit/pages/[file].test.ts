// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The files written at build time under names Astro would skip: _headers and _redirects.
import { describe, expect, test } from "vitest";
import { GET, getStaticPaths } from "../../../src/pages/[file]";
import { headers, redirects } from "../../../src/lib/machine";

describe("GET", { tags: ["smoke"] }, () => {
  test.each([
    ["_headers", headers],
    ["_redirects", redirects],
  ])("writes %s, as text", async (file, make) => {
    expect(getStaticPaths()).toContainEqual({ params: { file } });
    const res = await GET({ params: { file } } as unknown as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe(make());
  });
});
