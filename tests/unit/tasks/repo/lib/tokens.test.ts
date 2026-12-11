// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The token generator (generators map 1 to 3): design/tokens.json becomes tokens.css and
// tokens.ts, and `--check` fails when either is stale (style pass N-091).
import { describe, expect, test } from "vitest";
import {
  alias,
  fixed,
  formatted,
  main,
  OUTPUT,
  OUTPUT_TS,
  oklch,
  render,
  renderTs,
  SOURCE,
  type Group,
} from "../../../../../.config/mise/tasks/repo/lib/tokens";
import { captureConsole } from "../../../../helpers/console";
import { readIn, repoFile, tempDir } from "../../../../helpers/fs";

const tokens = (): Record<string, Group> => JSON.parse(repoFile(SOURCE)) as Record<string, Group>;

describe("fixed", { tags: ["sanity"] }, () => {
  test.each([
    [0.0005, 3, "0.000"],
    [0.0015, 3, "0.002"],
    [1.25, 1, "1.2"],
    [1.35, 1, "1.4"],
    [2.4567, 2, "2.46"],
  ])("rounds %d to %d places as %s, ties to even", (value, places, want) => {
    expect(fixed(value, places)).toBe(want);
  });
});

describe("oklch", { tags: ["sanity"] }, () => {
  test.each([
    ["#000000", "oklch(0.0% 0 0)"],
    ["#FFFFFF", "oklch(100.0% 0 0)"],
    ["#808080", "oklch(60.0% 0 0)"],
  ])("%s, a grey, has no chroma or hue", (hex, want) => {
    expect(oklch(hex)).toBe(want);
  });

  test("a color has its chroma and a hue from 0 to 360", () => {
    expect(oklch("#FF0000")).toBe("oklch(62.8% 0.258 29.2)");
    expect(oklch("#0000FF")).toMatch(/^oklch\(45\.2% 0\.313 264\.\d\)$/);
  });
});

describe("alias", { tags: ["sanity"] }, () => {
  test("a palette reference becomes its custom property", () => {
    expect(alias("{color.palette.teal-500}")).toBe("var(--palette-teal-500)");
  });

  test.each(["{color.light.ink}", "#123456", ""])("refuses %j", (value) => {
    expect(() => alias(value)).toThrow(`Unsupported color alias: ${value}`);
  });
});

/** A color token's value in a block of the generated CSS. */
const colorIn = (block: string, name: string): string | undefined =>
  new RegExp(`--color-${name}: ([^;]+);`).exec(block)?.[1];

describe("render", { tags: ["sanity"] }, () => {
  test("writes every palette color, both themes and the fluid type scale", () => {
    const css = render(tokens());
    expect(css).toMatch(/--palette-[\w-]+: #[0-9A-F]{6}; \/\* oklch\(/);
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toMatch(/--text-\w+: clamp\(/);
    expect(css).toContain(`Generated from ${SOURCE}`);
  });

  test("a fluid size that shrinks as the window grows still has its smaller bound first", () => {
    const css = render(tokens());
    const small = /--text-small: clamp\(([\d.]+)rem, [^,]+, ([\d.]+)rem\);/.exec(css);
    expect(small).not.toBeNull();
    expect(Number(small?.[1])).toBeLessThan(Number(small?.[2]));
  });

  test("a hovered entry on a surface has its own color, unlike the surface, in both themes", () => {
    const css = render(tokens());
    const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
    for (const block of [css, dark]) {
      expect(colorIn(block, "surface-hover")).toBeTruthy();
      expect(colorIn(block, "surface-hover")).not.toBe(colorIn(block, "surface"));
    }
  });

  test("a font size with no fluid step stops, naming it", () => {
    const t = tokens();
    const size = (t["font"] as Group)["size"] as Group;
    size["huge"] = { $type: "dimension", $value: { value: 99, unit: "px" } };
    expect(() => render(t)).toThrow('No fluid step for font size "huge"');
  });
});

describe("renderTs", { tags: ["sanity"] }, () => {
  test("resolves each theme role to its palette hex", () => {
    const ts = renderTs(tokens());
    expect(ts).toContain("export const palette = {");
    expect(ts).toMatch(/export const dark = \{\n {2}"[\w-]+": "#[0-9A-F]{6}",/);
  });

  test.each(["{color.palette.no-such}", "plain"])("refuses the role alias %j", (value) => {
    const t = tokens();
    ((t["color"] as Group)["light"] as Group)["ink"] = { $value: value };
    expect(() => renderTs(t)).toThrow(`Unsupported color alias: ${value}`);
  });
});

describe("formatted", { tags: ["sanity"] }, () => {
  test("formats with the repo's oxfmt settings", () => {
    expect(formatted("a{color:red}")).toBe("a {\n  color: red;\n}\n");
  });

  test("a file oxfmt can't parse stops with its error", () => {
    expect(() => formatted("a{")).toThrow(/oxfmt failed:.*unclosed block/s);
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the checked-in files match the token file", () => {
    captureConsole();
    expect(main(true)).toBe(0);
  });

  test("--check names each stale file; a write fixes both", () => {
    const printed = captureConsole();
    const dir = tempDir({ [SOURCE]: repoFile(SOURCE), [OUTPUT]: "stale" });
    expect(main(true, dir)).toBe(1);
    expect(printed.error).toEqual([
      expect.stringContaining(`${OUTPUT} is out of date`),
      expect.stringContaining(`${OUTPUT_TS} is out of date`),
    ]);
    expect(main(false, dir)).toBe(0);
    expect(readIn(dir, OUTPUT)).toBe(repoFile(OUTPUT));
    expect(readIn(dir, OUTPUT_TS)).toBe(repoFile(OUTPUT_TS));
    expect(main(true, dir)).toBe(0);
  });
});
