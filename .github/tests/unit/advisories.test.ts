// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An advisory the pull request's dependency review lets through is one the local scan also
// ignores, so each has a written reason and an expiry, and both checks agree.
import { readFileSync } from "node:fs";
import { parse as parseToml } from "smol-toml";
import { describe, expect, test } from "vitest";
import { jobSteps } from "../helpers/workflows";

interface Ignored {
  id: string;
  effectiveUntil?: unknown;
  reason?: string;
}

/** The advisories a dependency review step lets through. */
const allowedBy = (allow: unknown): string[] =>
  String(allow ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);

/** What is wrong with the local scan's ignore for an allowed advisory, on a day. */
const ignoreProblems = (allowed: string[], ignored: Ignored[], today: Date): string[] =>
  allowed.flatMap((id) => {
    const entry = ignored.find((v) => v.id === id);
    if (!entry) return [`${id}: the osv-scanner config doesn't ignore it`];
    if (!entry.reason?.trim()) return [`${id}: no reason is written`];
    const until = new Date(String(entry.effectiveUntil ?? ""));
    if (Number.isNaN(until.getTime())) return [`${id}: no expiry is written`];
    return until < today ? [`${id}: its ignore ran out on ${String(entry.effectiveUntil)}`] : [];
  });

describe("allowed advisories", { tags: ["smoke"] }, () => {
  test("every advisory the dependency review allows has a dated ignore in the osv-scanner config", () => {
    const review = jobSteps().find((s) => s.uses?.startsWith("actions/dependency-review-action@"));
    expect(review?.file).toBe(".github/workflows/pr.yml");
    const osv = parseToml(readFileSync(".config/osv-scanner.toml", "utf8")) as {
      IgnoredVulns?: Ignored[];
    };
    expect(
      ignoreProblems(allowedBy(review?.with["allow-ghsas"]), osv.IgnoredVulns ?? [], new Date()),
    ).toEqual([]);
  });

  test("an allowed advisory with no ignore, no reason, no date or a past one is named", () => {
    const today = new Date("2027-01-10");
    const ignored: Ignored[] = [
      { id: "GHSA-good", reason: "not reached", effectiveUntil: "2027-03-01" },
      { id: "GHSA-blank", reason: "  ", effectiveUntil: "2027-03-01" },
      { id: "GHSA-undated", reason: "not reached" },
      { id: "GHSA-old", reason: "not reached", effectiveUntil: "2026-12-31" },
    ];
    expect(allowedBy("GHSA-good, GHSA-none\nGHSA-old")).toEqual([
      "GHSA-good",
      "GHSA-none",
      "GHSA-old",
    ]);
    expect(
      ignoreProblems(
        ["GHSA-good", "GHSA-none", "GHSA-blank", "GHSA-undated", "GHSA-old"],
        ignored,
        today,
      ),
    ).toEqual([
      "GHSA-none: the osv-scanner config doesn't ignore it",
      "GHSA-blank: no reason is written",
      "GHSA-undated: no expiry is written",
      "GHSA-old: its ignore ran out on 2026-12-31",
    ]);
  });
});
