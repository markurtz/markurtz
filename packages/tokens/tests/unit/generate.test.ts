// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The token generator: tokens.json becomes tokens.css and index.ts, and `--check` fails when either is stale.
import { describe, expect, test } from "vitest";
import {
  alias,
  fixed,
  formatted,
  main,
  OUTPUT,
  OUTPUT_TS,
  oklch,
  paletteHex,
  render,
  renderTs,
  SOURCE,
  type Group,
  type Token,
} from "../../src/generate";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, repoFile, tempDir } from "@markurtz/testing/fs";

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

/** A palette color, with the components given. */
const color = (components: readonly number[] | undefined, hex: string) => ({
  $type: "color",
  $value: { colorSpace: "srgb", ...(components && { components }), hex },
});

describe("paletteHex", { tags: ["sanity"] }, () => {
  test("a color whose components are its hex's channels gives the hex, uppercase", () => {
    expect(paletteHex("teal", color([0.3137, 0.6863, 0.6667], "#50afaa"))).toBe("#50AFAA");
  });

  test.each([
    ["none", undefined],
    ["two channels", [0.3137, 0.6863]],
    ["another color's", [0.3137, 0.6863, 0.5]],
  ])("refuses components that aren't the hex's: %s", (_what, components) => {
    expect(() => paletteHex("teal", color(components, "#50AFAA"))).toThrow(
      "color.palette.teal: components must be the three channels of #50AFAA",
    );
  });

  test("every palette color in the token file has components that match its hex", () => {
    const palette = (tokens()["color"] as Group)["palette"] as Record<string, never>;
    for (const [name, token] of Object.entries(palette))
      expect(paletteHex(name, token)).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe("alias", { tags: ["sanity"] }, () => {
  const palette = (tokens()["color"] as Group)["palette"] as Group;

  test("a palette reference becomes its custom property", () => {
    expect(alias("{color.palette.teal-500}", palette)).toBe("var(--palette-teal-500)");
  });

  test.each(["{color.light.ink}", "{color.palette.no-such}", "#123456", ""])(
    "refuses %j",
    (value) => {
      expect(() => alias(value, palette)).toThrow(`Unsupported color alias: ${value}`);
    },
  );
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

  test("every size token is written, a new one included", () => {
    const t = tokens();
    (t["size"] as Group)["gutter"] = { $type: "dimension", $value: { value: 2, unit: "rem" } };
    const css = render(t);
    for (const name of ["frame", "measure", "target", "gutter"])
      expect(css).toMatch(new RegExp(`--${name}: [\\d.]+(px|rem|ch);`));
  });

  test("reduced motion stops every duration, a new one included", () => {
    const t = tokens();
    (t["duration"] as Group)["glacial"] = { $type: "duration", $value: { value: 2, unit: "s" } };
    const css = render(t);
    const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
    for (const name of [...Object.keys(tokens()["duration"] as Group), "glacial"].filter(
      (k) => !k.startsWith("$"),
    ))
      expect(reduced).toContain(`--duration-${name}: 0ms;`);
  });

  test("each font size's value is its fluid step at the widest window", () => {
    const sizes = (tokens()["font"] as Group)["size"] as Group;
    const fluid = (sizes["$extensions"] as Record<string, Record<string, unknown>>)[
      "com.markkurtz.fluid"
    ] as { maxBase: number; maxRatio: number; steps: Record<string, number> };
    const off = Object.entries(fluid.steps).filter(([name, step]) => {
      const { value } = (sizes[name] as { $value: { value: number } }).$value;
      return Math.abs(value - fluid.maxBase * fluid.maxRatio ** step) >= 0.005;
    });
    expect(off).toEqual([]);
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

describe("what the token file may hold", { tags: ["sanity"] }, () => {
  test.each(["#abc", "#12345", "#GGGGGG", "123456", "#1234567"])("%s is no color", (hex) => {
    expect(() => oklch(hex)).toThrow(`Not a six-digit hex color: ${hex}`);
    const t = tokens();
    ((t["color"] as Group)["palette"] as Group)["teal-500"] = {
      $value: { colorSpace: "srgb", hex },
    };
    expect(() => render(t)).toThrow(`color.palette.teal-500: needs a six-digit hex, not ${hex}`);
    expect(() => renderTs(t)).toThrow(/needs a six-digit hex/);
  });

  test("spacing is in px, which is what its rem is worked out from", () => {
    const t = tokens();
    (t["space"] as Group)["4"] = { $value: { value: 1, unit: "rem" } };
    expect(() => render(t)).toThrow('Space "4" is in rem: spacing is in px');
  });

  test.each(["navy-950", "teal-400", "black"])(
    "the shadow and focus ring name a palette color that is there: without %s it stops",
    (name) => {
      const t = tokens();
      delete ((t["color"] as Group)["palette"] as Group)[name];
      // No role may name it either, so only the generator's own values are left to.
      for (const mode of ["light", "dark"])
        for (const [role, token] of Object.entries((t["color"] as Group)[mode] as Group))
          if ((token as Token).$value === `{color.palette.${name}}`)
            ((t["color"] as Group)[mode] as Group)[role] = { $value: "{color.palette.white}" };
      expect(() => render(t)).toThrow(`Unsupported color alias: {color.palette.${name}}`);
    },
  );

  test("an easing curve is written as its four numbers, which the formatter spells in full", async () => {
    expect(render(tokens())).toContain("--ease-out: cubic-bezier(0.2,0.7,0.2,1);");
    const [css] = await formatted([["tokens.css", render(tokens())]]);
    expect(css).toContain("--ease-out: cubic-bezier(0.2, 0.7, 0.2, 1);");
  });
});

describe("formatted", { tags: ["sanity"] }, () => {
  test("formats each file with the repo's oxfmt settings, in order", async () => {
    expect(
      await formatted([
        ["a.css", "a{color:red}"],
        ["b.ts", "export const b={c:1}"],
      ]),
    ).toEqual(["a {\n  color: red;\n}\n", "export const b = { c: 1 };\n"]);
    // The repo's own line width, not the formatter's default of 80.
    const long = `export const words = ["${"a".repeat(30)}", "${"b".repeat(30)}"];\n`;
    expect(await formatted([["c.ts", long]])).toEqual([long]);
  });

  test("a file oxfmt can't parse stops with its error, naming the file", async () => {
    await expect(formatted([["a.ts", "const = ;"]])).rejects.toThrow(/^oxfmt failed: a\.ts: /);
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the checked-in files match the token file", async () => {
    captureConsole();
    expect(await main(true)).toBe(0);
  });

  test("--check names each stale file; a write fixes both", async () => {
    const printed = captureConsole();
    const dir = tempDir({
      [SOURCE]: repoFile(SOURCE),
      [OUTPUT]: "stale",
      ".config/oxfmtrc.json": repoFile(".config/oxfmtrc.json"),
    });
    expect(await main(true, dir)).toBe(1);
    expect(printed.error).toEqual([
      expect.stringContaining(`${OUTPUT} is out of date`),
      expect.stringContaining(`${OUTPUT_TS} is out of date`),
    ]);
    expect(await main(false, dir)).toBe(0);
    expect(readIn(dir, OUTPUT)).toBe(repoFile(OUTPUT));
    expect(readIn(dir, OUTPUT_TS)).toBe(repoFile(OUTPUT_TS));
    expect(await main(true, dir)).toBe(0);
  });
});
