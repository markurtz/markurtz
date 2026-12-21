// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A block's words drawn as the site draws them: paragraphs with italic, bold and links; anything
// else as written.
import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, test } from "vitest";
import { Markdown } from "../../../../../src/page/views/page/Markdown.tsx";

describe("a block's words", { tags: ["smoke"] }, () => {
  test("paragraphs, each with its marks drawn, nested too", () => {
    const { container } = render(
      createElement(Markdown, {
        text: "One *two* _three_\nfour.\n\n\n**Bold [a *link*](https://x.test)** # not a heading",
      }),
    );
    expect([...container.querySelectorAll("p")].map((p) => p.innerHTML)).toEqual([
      "One <em>two</em> <em>three</em> four.",
      '<strong>Bold <a href="https://x.test" target="_blank" rel="noreferrer">a <em>link</em></a></strong> # not a heading',
    ]);
  });
});
