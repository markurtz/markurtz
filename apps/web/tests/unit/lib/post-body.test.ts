// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A post's words as its page's sections and blocks, in the order written: each `## ` heading a
// section, the words between text blocks, a line of the post's own pictures a media block; a
// heading inside code is code; a picture kept beside the post stays in its words.
import { describe, expect, test } from "vitest";
import { bodyLayout, headingId, localPicture, splitPictures } from "../../../src/lib/post-body";

const BODY = `The opening words.

![The chart](./chart.png)

## The cost of design

Words one.

![Kayaks at dawn](3, 4)

\`\`\`py
## not a heading
\`\`\`

More words.

## What's next?

![](7)

## What's next?

Again.`;

describe("bodyLayout", { tags: ["sanity"] }, () => {
  test("sections from headings, text and media blocks in the order written", () => {
    const layout = bodyLayout(BODY, { intro: "Kept." });
    expect(layout.flow).toBe("written");
    expect(layout.intro).toBe("Kept.");
    expect(layout.sections).toEqual([
      { id: "the-cost-of-design", title: "The cost of design" },
      { id: "whats-next", title: "What's next?" },
      { id: "whats-next-1", title: "What's next?" },
    ]);
    expect(layout.blocks).toEqual([
      {
        id: "words-b1",
        type: "text",
        text: "The opening words.\n\n![The chart](./chart.png)",
      },
      {
        id: "the-cost-of-design-b1",
        type: "text",
        text: "Words one.",
        at: { end: "the-cost-of-design" },
      },
      {
        id: "the-cost-of-design-b2",
        type: "media",
        items: [3, 4],
        caption: "Kayaks at dawn",
        at: { end: "the-cost-of-design" },
      },
      {
        id: "the-cost-of-design-b3",
        type: "text",
        text: "```py\n## not a heading\n```\n\nMore words.",
        at: { end: "the-cost-of-design" },
      },
      { id: "whats-next-b1", type: "media", items: [7], at: { end: "whats-next" } },
      { id: "whats-next-1-b1", type: "text", text: "Again.", at: { end: "whats-next-1" } },
    ]);
  });

  test("a heading's id: its words in lower case, joined by hyphens; ids the layout keeps get a word more", () => {
    expect(headingId("What's next?")).toBe("whats-next");
    expect(headingId("  A -- B  ")).toBe("a-b");
    expect(headingId("???")).toBe("section");
    expect(bodyLayout("## Lead\n\nWords.").sections[0]?.id).toBe("lead-section");
    expect(bodyLayout("").blocks).toEqual([]);
  });
});

describe("pictures kept beside a post", { tags: ["sanity"] }, () => {
  test("a text block's words split around them", () => {
    expect(splitPictures("One.\n\n![A chart](./chart.png)\n\nTwo.")).toEqual([
      "One.",
      { alt: "A chart", src: "./chart.png" },
      "Two.",
    ]);
    expect(splitPictures("Inline ![x](./a.png) stays.")).toEqual(["Inline ![x](./a.png) stays."]);
    const code = "```md\n![A chart](./chart.png)\n```";
    expect(splitPictures(code)).toEqual([code]);
  });

  test("found in the post's folder, or the build stops", () => {
    const folder = "2023-03-2022-state-of-competitive-ml-the-downfall-of-tensorflow";
    expect(localPicture(folder, "./pytorch-vs-tensorflow.png").width).toBeGreaterThan(0);
    expect(() => localPicture(folder, "./gone.png")).toThrow(/no picture \.\/gone\.png/);
  });
});
