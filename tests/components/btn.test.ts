// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import Btn from "../../src/components/Btn.astro";
import { pageContext } from "../../src/lib/html";

test("a button link shows its held marks", async () => {
  const container = await AstroContainer.create();
  const html = await container.renderToString(Btn, {
    props: { href: "x/", label: "Go ⟦now⟧" },
    locals: { ctx: pageContext("") },
  });
  expect(html).toContain('<span class="tbd"');
});
