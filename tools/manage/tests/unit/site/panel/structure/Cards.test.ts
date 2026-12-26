// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A run of cards' "more" link as it is typed: what its words and its address can't hold.
import { describe, expect, test } from "vitest";
import { moreProblem } from "../../../../../src/site/panel/structure/Cards.tsx";

describe("a run's more link, as typed", { tags: ["sanity"] }, () => {
  test("its words can't hold the mark that ends them", () => {
    expect(moreProblem("words", "See all talks")).toBeUndefined();
    expect(moreProblem("words", "See [all] talks")).toBe("The words can't hold a ] mark.");
  });

  test("its address can't hold a space or the mark that ends it", () => {
    expect(moreProblem("address", "/professional/speaking/")).toBeUndefined();
    expect(moreProblem("address", " /professional/speaking/ ")).toBeUndefined();
    expect(moreProblem("address", "/professional/my talks/")).toBe(
      "The address can't hold a space or a ) mark.",
    );
    expect(moreProblem("address", "/talks/(old)")).toBe(
      "The address can't hold a space or a ) mark.",
    );
  });
});
