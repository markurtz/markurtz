// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import { paperLinks, repoName, yearOf } from "../../../src/lib/entries";

describe("entries", { tags: ["sanity"] }, () => {
  test("a date's year, from a year or a month", () => {
    expect([yearOf("2024"), yearOf("2024-10")]).toEqual([2024, 2024]);
  });

  test("software shows its repository's owner and name, or its owner and title without one", () => {
    expect(repoName({ repo: "vllm-project/guidellm", title: "GuideLLM" })).toEqual({
      owner: "vllm-project",
      name: "guidellm",
    });
    expect(repoName({ owner: "Burst", title: "ML platform" })).toEqual({
      owner: "Burst",
      name: "ML platform",
    });
    expect(repoName({ title: "Alone" })).toEqual({ owner: "", name: "Alone" });
  });

  test("a paper's links elsewhere keep their order; a file of its own is left to its record", () => {
    expect(
      paperLinks({ links: { PDF: 2, arXiv: "https://a.test/", Code: "https://c.test/" } }),
    ).toEqual([
      { label: "arXiv", url: "https://a.test/" },
      { label: "Code", url: "https://c.test/" },
    ]);
    expect(paperLinks({})).toEqual([]);
  });
});
