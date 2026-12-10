// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The Colophon (pages map row 11): it asks for permission through the one site report form.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../support/pages";

const FILE = "colophon.astro";

describe("colophon.astro", { tags: ["sanity"] }, () => {
  test("links the one report form", async () => {
    expect((await renderRoute(FILE)).body).toContain("template=bug_report.yml");
  });
});
