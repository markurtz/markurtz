// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every YAML file the tool writes is laid out as the repo's formatter lays it out.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { formatYaml, writeYaml } from "../../../src/shared/yaml.ts";
import { scratch } from "../../helpers/media.ts";

const LONG = `title: X
tags: [aaaaaaaaaa, bbbbbbbbbbbbb, cccccccccccccc, dddddddddddddd, eeeeeeeeeeeeeee, ffffffffffffff, gggggggggggg]
facts: {a: 1}
`;

describe("formatYaml", { tags: ["smoke"] }, () => {
  // First in the file, so the formatter is still starting: it can't answer within no wait at all.
  // A fresh formatter loads oxfmt again, which takes seconds on a busy machine.
  test(
    "refuses a write the formatter doesn't answer in time, and starts afresh after",
    { timeout: 30_000 },
    () => {
      expect(() => formatYaml("page.yaml", LONG, 0)).toThrow(/took over 0 ms/);
      expect(formatYaml("page.yaml", "a: 1\n")).toBe("a: 1\n");
    },
  );

  test("breaks a long flow list over lines, as oxfmt does, and pads a flow map", () => {
    expect(formatYaml("page.yaml", LONG)).toBe(`title: X
tags:
  [
    aaaaaaaaaa,
    bbbbbbbbbbbbb,
    cccccccccccccc,
    dddddddddddddd,
    eeeeeeeeeeeeeee,
    ffffffffffffff,
    gggggggggggg,
  ]
facts: { a: 1 }
`);
  });

  test("leaves a file already in the formatter's layout as it is, comments and all", () => {
    const text = "# a page\ntitle: X # its name\ntags: [a, b]\nbody:\n  - text: |\n      Words.\n";
    expect(formatYaml("page.yaml", text)).toBe(text);
  });

  test("answers many calls in a row from one worker", () => {
    for (let n = 0; n < 50; n++) expect(formatYaml("a.yaml", `n: ${n}\n`)).toBe(`n: ${n}\n`);
  });

  test("refuses YAML that doesn't parse", () => {
    expect(() => formatYaml("page.yaml", "a: [b\n")).toThrow(/couldn't format page.yaml/);
  });
});

describe("writeYaml", { tags: ["smoke"] }, () => {
  test("writes the formatted text and gives it back", () => {
    const file = join(scratch(), "page.yaml");
    const out = writeYaml(file, LONG);
    expect(readFileSync(file, "utf8")).toBe(out);
    expect(out).toContain("facts: { a: 1 }");
  });
});
