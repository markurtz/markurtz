// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A gallery page's words: the little Markdown a note needs, made into elements, never into HTML.
import { describe, expect, test } from "vitest";
import { paragraphs } from "../../../../src/scripts/clients/words";

/** Some Markdown as the HTML its elements make. */
const html = (markdown: string): string[] => paragraphs(markdown).map((p) => p.outerHTML);

describe("a gallery's words", { tags: ["smoke"] }, () => {
  test("split into paragraphs at a blank line, keeping a line break", () => {
    expect(html("Hi both!\nSee you soon.\n\n  Enjoy.  ")).toEqual([
      "<p>Hi both!<br>See you soon.</p>",
      "<p>Enjoy.</p>",
    ]);
  });

  test("keep strong, emphasis and links to other sites", () => {
    expect(
      html("**Thank you** for *everything*, _really_: [the venue](https://venue.example/a?b=1)"),
    ).toEqual([
      '<p><strong>Thank you</strong> for <em>everything</em>, <em>really</em>: <a href="https://venue.example/a?b=1" rel="noopener noreferrer">the venue</a></p>',
    ]);
    expect(html("[**Write** me](mailto:me@example.com)")).toEqual([
      '<p><a href="mailto:me@example.com" rel="noopener noreferrer"><strong>Write</strong> me</a></p>',
    ]);
  });

  test("emphasis may end in punctuation, and a name with underscores is not emphasis", () => {
    expect(html("_Really?_ Yes, _really!_")).toEqual([
      "<p><em>Really?</em> Yes, <em>really!</em></p>",
    ]);
    expect(html("the file my_photo_01 is yours")).toEqual(["<p>the file my_photo_01 is yours</p>"]);
  });

  test.each(["", "   ", "\n\n  \n"])("nothing but spaces (%j) makes no paragraph", (text) => {
    expect(html(text)).toEqual([]);
  });

  test("read anything else as written: no HTML, no other links", () => {
    expect(
      html('<img src=x onerror="alert(1)"> [x](javascript:void) [y](http://a.example)'),
    ).toEqual(['<p>&lt;img src=x onerror="alert(1)"&gt; x y</p>']);
    expect(html("snake_case_word and 2*3*4")).toEqual(["<p>snake_case_word and 2<em>3</em>4</p>"]);
  });
});
