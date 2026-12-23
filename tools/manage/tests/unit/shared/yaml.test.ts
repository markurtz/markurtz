// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every YAML file the tool writes is laid out as the repo's YAML formatter, yamlfmt, lays it out.
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { formatYaml, writeYaml } from "../../../src/shared/yaml.ts";
import { scratch } from "../../helpers/media.ts";

const LONG = `title: X
tags: [aaaaaaaaaa, bbbbbbbbbbbbb, cccccccccccccc, dddddddddddddd, eeeeeeeeeeeeeee, ffffffffffffff, gggggggggggg]
facts: {a: 1}
`;

describe("formatYaml", { tags: ["smoke"] }, () => {
  test("keeps a long flow list on one line and a flow map tight, as yamlfmt does", () => {
    expect(formatYaml("page.yaml", LONG)).toBe(LONG);
    expect(formatYaml("page.yaml", "a: { b: 1 }\nc:\n    - d\n")).toBe("a: {b: 1}\nc:\n  - d\n");
  });

  test("leaves a file already in the formatter's layout as it is, comments and all", () => {
    const text = "# a page\ntitle: X # its name\ntags: [a, b]\nbody:\n  - text: |-\n      Words.\n";
    expect(formatYaml("page.yaml", text)).toBe(text);
  });

  test("leaves every content file as it is, so a save changes only what it edits", () => {
    const content = resolve(import.meta.dirname, "../../../../../apps/web/src/content");
    const files = readdirSync(content, { recursive: true, encoding: "utf8" }).filter((f) =>
      /\.ya?ml$/.test(f),
    );
    expect(files.length).toBeGreaterThan(100);
    const changed = files.filter((f) => {
      const text = readFileSync(join(content, f), "utf8");
      return formatYaml(f, text) !== text;
    });
    expect(changed).toEqual([]);
  });

  test("refuses YAML that doesn't parse, a formatter that isn't there, and one too slow", () => {
    expect(() => formatYaml("page.yaml", "a: [b\n")).toThrow(/couldn't format page.yaml: yaml:/);
    expect(() => formatYaml("page.yaml", "a: 1\n", 1000, "no-such-yamlfmt")).toThrow(
      "couldn't format page.yaml: no-such-yamlfmt isn't installed; run mise install",
    );
    expect(() => formatYaml("page.yaml", "a: 1\n", 1000, "false")).toThrow(
      "couldn't format page.yaml: it stopped with 1",
    );
    const slow = join(scratch(), "slow");
    writeFileSync(slow, "#!/bin/sh\nsleep 5\n");
    chmodSync(slow, 0o755);
    expect(() => formatYaml("page.yaml", "a: 1\n", 50, slow)).toThrow(
      "formatting page.yaml took over 50 ms",
    );
  });
});

describe("writeYaml", { tags: ["smoke"] }, () => {
  test("writes the formatted text and gives it back", () => {
    const file = join(scratch(), "page.yaml");
    const out = writeYaml(file, "facts: { a: 1 }\n");
    expect(readFileSync(file, "utf8")).toBe(out);
    expect(out).toBe("facts: {a: 1}\n");
  });
});
