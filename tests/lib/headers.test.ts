// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { headerRules, headersFile } from "../../config/headers";

describe("the full header set (N-095) @sanity", () => {
  test("pages may not be framed, and embeds may be framed anywhere", () => {
    const [pages, embeds] = headerRules();
    expect(pages?.headers["Content-Security-Policy"]).toMatch(/frame-ancestors 'none'$/);
    expect(embeds?.headers["Content-Security-Policy"]).toMatch(/frame-ancestors \*$/);
    expect(embeds?.headers["X-Robots-Tag"]).toBe("noindex");
  });

  test("every page rule carries HSTS and nosniff", () => {
    for (const rule of headerRules().slice(0, 2)) {
      expect(rule.headers["Strict-Transport-Security"]).toMatch(/max-age=63072000/);
      expect(rule.headers["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  test("the _headers file lists each rule", () => {
    const text = headersFile();
    expect(text).toMatch(/^\/\*\n {2}Strict-Transport-Security: /);
    expect(text).toContain("/embed/*\n  ! X-Frame-Options");
  });
});
