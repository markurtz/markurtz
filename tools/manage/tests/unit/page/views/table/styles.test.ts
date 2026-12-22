// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The table's own styles: what a selected row's colors would hide.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const CSS = readFileSync(
  join(import.meta.dirname, "../../../../../src/page/views/table/table.css"),
  "utf8",
);

/** The declarations of one rule, by its selector as written. */
const rule = (selector: string): string =>
  new RegExp(`(?:^|\\n)${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`).exec(CSS)?.[1] ?? "";

describe("the table's styles", { tags: ["smoke"] }, () => {
  test("a tag chip keeps its own ink: a selected row's would vanish on its fill", () => {
    const chip = rule(".cell-tag");
    expect(chip).toContain("background: var(--color-surface-sunken)");
    expect(chip).toContain("color: var(--color-ink)");
  });
});
