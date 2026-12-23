// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The pictures a hosted post keeps beside its page.yaml: a text row's words split around them, and
// each found in the post's folder.
import { describe, expect, test } from "vitest";
import { localPicture, splitPictures } from "../../../src/lib/post-body";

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
