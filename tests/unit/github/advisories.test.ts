// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// An advisory the pull request's dependency review lets through is one the local scan also
// ignores, so each has a written reason and an expiry, and both checks agree.
import { readFileSync } from "node:fs";
import { parse as parseToml } from "smol-toml";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

type Step = { uses?: string; with?: Record<string, string> };

describe("allowed advisories", { tags: ["smoke"] }, () => {
  test("every advisory the dependency review allows has a dated ignore in the osv-scanner config", () => {
    const pr = parse(readFileSync(".github/workflows/pr.yml", "utf8")) as {
      jobs: Record<string, { steps?: Step[] }>;
    };
    const review = Object.values(pr.jobs)
      .flatMap((j) => j.steps ?? [])
      .find((s) => s.uses?.startsWith("actions/dependency-review-action@"));
    const allowed = String(review?.with?.["allow-ghsas"] ?? "")
      .split(/[\s,]+/)
      .filter(Boolean);
    const osv = parseToml(readFileSync(".config/osv-scanner.toml", "utf8")) as {
      IgnoredVulns?: { id: string; effectiveUntil?: unknown; reason?: string }[];
    };
    const ignored = new Map((osv.IgnoredVulns ?? []).map((v) => [v.id, v]));
    expect(allowed.length).toBeGreaterThan(0);
    const undated = allowed.filter(
      (id) => !ignored.get(id)?.reason || !ignored.get(id)?.effectiveUntil,
    );
    expect(undated).toEqual([]);
  });
});
