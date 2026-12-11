// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Every workflow, with every trigger it has, is in .github/WORKFLOWS.md's
// workflows table. `mise run format` writes that column (repo/lib/readmes.ts); this checks the
// table and the files agree, so a new trigger can't go unlisted.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, test } from "vitest";
import { cells, triggers } from "../../../.config/mise/tasks/repo/lib/readmes";
import { workflows } from "../../helpers/workflows";

const README = ".github/WORKFLOWS.md";

/** The workflows table's Trigger column, by file name. */
const listed = (text: string): Map<string, string> => {
  const start = text.indexOf("<!-- table:workflows -->");
  const end = text.indexOf("<!-- /table -->", start);
  return new Map(
    text
      .slice(start, end)
      .split("\n")
      .filter((row) => row.startsWith("| `"))
      .map((row) => cells(row))
      .map(([name = "", trigger = ""]) => [name.replace(/`/g, ""), trigger] as const),
  );
};

describe("the trigger table", { tags: ["smoke"] }, () => {
  const table = listed(readFileSync(README, "utf8"));

  test.each(workflows().map((w) => [basename(w.file), w.file] as const))(
    "%s is listed with its triggers",
    (name, file) => {
      expect(table.get(name)).toBe(triggers(file));
    },
  );

  test("the table lists no workflow that's gone", () => {
    const files = new Set(workflows().map((w) => basename(w.file)));
    expect([...table.keys()].filter((name) => !files.has(name))).toEqual([]);
  });
});

describe("listed", { tags: ["sanity"] }, () => {
  test("reads each row's name and trigger", () => {
    const text =
      "<!-- table:workflows -->\n| Workflow | Trigger | What |\n| :-- | :-- | :-- |\n| `a.yml` | Push to `main` | x |\n<!-- /table -->\n";
    expect(listed(text)).toEqual(new Map([["a.yml", "Push to `main`"]]));
  });
});
