// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The counted and fetched numbers: with no fetch (tests never set FETCH_METRICS), the stored ones.
import { describe, expect, test } from "vitest";
import { content } from "../../src/lib/content";
import {
  CITATIONS,
  PAPERS,
  PATENTS,
  STARS,
  citesOf,
  compact,
  filledHandle,
  homeStats,
} from "../../src/lib/metrics";
import { siteConfig } from "../../src/site.config";

describe("metrics @smoke", () => {
  test("without a fetch, stars and citations are the stored numbers", () => {
    expect(STARS).toBe(siteConfig.metrics.stars);
    expect(CITATIONS).toBe(siteConfig.metrics.citations);
  });

  test("papers, patents and talks are counted from the stored items", () => {
    expect(PAPERS).toBe(content.research.filter((p) => p.kind === "Paper").length);
    expect(PATENTS).toBe(content.research.filter((p) => p.kind === "Patent").length);
    expect(homeStats().map((s) => s.value)).toEqual([
      compact(STARS),
      String(PAPERS),
      String(PATENTS),
      String(content.talks.length),
    ]);
  });

  test("only papers carry citations", () => {
    for (const p of content.research)
      expect(citesOf(p) === undefined).toBe(p.kind !== "Paper" || p.cites === undefined);
  });

  test("big counts are shortened and handles are filled", () => {
    expect(compact(950)).toBe("950");
    expect(compact(12_495)).toBe("12.5k");
    expect(filledHandle("{papers} papers · {citations} citations")).toBe(
      `${PAPERS} papers · ${CITATIONS.toLocaleString("en-US")} citations`,
    );
  });
});
