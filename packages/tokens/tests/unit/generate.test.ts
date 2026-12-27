// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The token generator: tokens.json becomes tokens.css and index.ts, and `--check` fails when
// either is stale. Every test runs the generator as its command does, on a token file of its own.
import { describe, expect, test } from "vitest";
import { main } from "../../src/generate";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, repoFile, tempDir } from "@markurtz/testing/fs";

/** The token file. */
const SOURCE = "packages/tokens/tokens.json";

/** The two files the generator writes, relative to the repo. */
const OUTPUT = "packages/tokens/src/tokens.css";
const OUTPUT_TS = "packages/tokens/src/index.ts";

/** A group of tokens, or of groups. */
type Group = Record<string, unknown>;

const tokens = (): Record<string, Group> => JSON.parse(repoFile(SOURCE)) as Record<string, Group>;

/** A group inside the token file, by its path. */
const group = (t: Record<string, Group>, ...path: string[]): Group =>
  path.reduce<Group>((at, key) => at[key] as Group, t);

/** A repo that holds only a token file and the formatter's settings. */
const repoOf = (t: Record<string, Group>): string =>
  tempDir({
    [SOURCE]: JSON.stringify(t),
    ".config/oxfmtrc.json": repoFile(".config/oxfmtrc.json"),
  });

/** What the generator writes from a token file: the CSS and the TypeScript module. */
const written = async (t = tokens()): Promise<{ css: string; ts: string }> => {
  captureConsole();
  const dir = repoOf(t);
  expect(await main(false, dir)).toBe(0);
  return { css: readIn(dir, OUTPUT), ts: readIn(dir, OUTPUT_TS) };
};

/** A palette color whose components are its hex's channels, unless others are given. */
const color = (hex: string, components?: readonly number[]) => ({
  $type: "color",
  $value: {
    colorSpace: "srgb",
    components:
      components ??
      [1, 3, 5].map(
        (i) => Math.round((Number.parseInt(hex.slice(i, i + 2), 16) / 255) * 1e4) / 1e4,
      ),
    hex,
  },
});

/** The token file with one more palette color. */
const withColor = (name: string, value: unknown): Record<string, Group> => {
  const t = tokens();
  group(t, "color", "palette")[name] = value;
  return t;
};

/** The token file with its type scale's smallest base size changed: the body size at step 0. */
const withBase = (minBase: number): Record<string, Group> => {
  const t = tokens();
  const fluid = (group(t, "font", "size")["$extensions"] as Record<string, Group>)[
    "com.markkurtz.fluid"
  ] as Group;
  fluid["minBase"] = minBase;
  return t;
};

describe("a size in rem", { tags: ["sanity"] }, () => {
  // The body size's smaller bound is the base size over 16, to three places.
  test.each([
    [17, "1.062"],
    [17.016, "1.064"],
    [17.5, "1.094"],
    [17.3, "1.081"],
  ])("a base of %dpx is %srem: a tie rounds to the even digit", async (base, want) => {
    const { css } = await written(withBase(base));
    expect(/--text-body: clamp\(([\d.]+)rem,/.exec(css)?.[1]).toBe(want);
  });
});

describe("a palette color", { tags: ["sanity"] }, () => {
  test.each([
    ["#000000", "oklch(0.0% 0 0)"],
    ["#FFFFFF", "oklch(100.0% 0 0)"],
    ["#808080", "oklch(60.0% 0 0)"],
  ])("%s, a grey, is noted with no chroma or hue", async (hex, want) => {
    const { css } = await written(withColor("sample", color(hex)));
    expect(css).toContain(`--palette-sample: ${hex.toLowerCase()}; /* ${want} */`);
  });

  test("a color is noted with its chroma and a hue from 0 to 360", async () => {
    const t = withColor("red", color("#FF0000"));
    group(t, "color", "palette")["blue"] = color("#0000FF");
    const { css } = await written(t);
    expect(css).toContain("--palette-red: #ff0000; /* oklch(62.8% 0.258 29.2) */");
    expect(css).toMatch(/--palette-blue: #0000ff; \/\* oklch\(45\.2% 0\.313 264\.\d\) \*\//);
  });

  test("whose components are its hex's channels is written as its hex, uppercase for scripts", async () => {
    const { css, ts } = await written(withColor("sample", color("#50afaa")));
    expect(css).toContain("--palette-sample: #50afaa;");
    expect(ts).toContain('sample: "#50AFAA"');
  });

  test.each([
    ["none", undefined],
    ["two channels", [0.3137, 0.6863]],
    ["another color's", [0.3137, 0.6863, 0.5]],
  ])("refuses components that aren't the hex's: %s", async (_what, components) => {
    const sample = color("#50AFAA", components ?? []);
    if (!components) delete (sample.$value as Partial<typeof sample.$value>).components;
    await expect(written(withColor("sample", sample))).rejects.toThrow(
      "color.palette.sample: components must be the three channels of #50AFAA",
    );
  });

  test.each(["#abc", "#12345", "#GGGGGG", "123456", "#1234567"])("%s is no color", async (hex) => {
    await expect(
      written(withColor("teal-500", { $value: { colorSpace: "srgb", hex } })),
    ).rejects.toThrow(`color.palette.teal-500: needs a six-digit hex, not ${hex}`);
  });

  test("every one in the token file is written, in both files", async () => {
    const { css, ts } = await written();
    const names = Object.keys(group(tokens(), "color", "palette")).filter(
      (name) => !name.startsWith("$"),
    );
    expect(names.length).toBeGreaterThan(40);
    for (const name of names) {
      expect(css).toMatch(new RegExp(`--palette-${name}: #[0-9a-f]{6}; /\\* oklch\\(`));
      expect(ts).toMatch(new RegExp(`"?${name}"?: "#[0-9A-F]{6}"`));
    }
  });
});

describe("a theme role", { tags: ["sanity"] }, () => {
  test("names a palette color, written as its custom property and resolved for scripts", async () => {
    const t = tokens();
    group(t, "color", "light")["ink"] = { $value: "{color.palette.teal-500}" };
    const { css, ts } = await written(t);
    expect(css).toContain("--color-ink: var(--palette-teal-500);");
    const teal = (group(t, "color", "palette")["teal-500"] as ReturnType<typeof color>).$value.hex;
    expect(/export const light = \{[^}]*\bink: "(#[0-9A-F]{6})"/.exec(ts)?.[1]).toBe(
      teal.toUpperCase(),
    );
    expect(ts).toContain("export const palette = {");
    expect(ts).toMatch(/export const dark = \{\n {2}"?[\w-]+"?: "#[0-9A-F]{6}",/);
  });

  test.each(["{color.light.ink}", "{color.palette.no-such}", "#123456", "plain", ""])(
    "refuses %j",
    async (value) => {
      const t = tokens();
      group(t, "color", "light")["ink"] = { $value: value };
      await expect(written(t)).rejects.toThrow(`Unsupported color alias: ${value}`);
    },
  );
});

/** A color token's value in a block of the generated CSS. */
const colorIn = (block: string, name: string): string | undefined =>
  new RegExp(`--color-${name}: ([^;]+);`).exec(block)?.[1];

describe("the CSS", { tags: ["sanity"] }, () => {
  test("holds every palette color, both themes and the fluid type scale", async () => {
    const { css } = await written();
    expect(css).toMatch(/--palette-[\w-]+: #[0-9a-f]{6}; \/\* oklch\(/);
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toMatch(/--text-\w+: clamp\(/);
    expect(css).toContain(`Generated from ${SOURCE}`);
  });

  test("a fluid size that shrinks as the window grows still has its smaller bound first", async () => {
    const { css } = await written();
    const small = /--text-small: clamp\(([\d.]+)rem, [^,]+, ([\d.]+)rem\);/.exec(css);
    expect(small).not.toBeNull();
    expect(Number(small?.[1])).toBeLessThan(Number(small?.[2]));
  });

  test("a hovered entry on a surface has its own color, unlike the surface, in both themes", async () => {
    const { css } = await written();
    const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
    for (const block of [css, dark]) {
      expect(colorIn(block, "surface-hover")).toBeTruthy();
      expect(colorIn(block, "surface-hover")).not.toBe(colorIn(block, "surface"));
    }
  });

  test("every size token is written, a new one included", async () => {
    const t = tokens();
    group(t, "size")["gutter"] = { $type: "dimension", $value: { value: 2, unit: "rem" } };
    const { css } = await written(t);
    for (const name of ["frame", "measure", "target", "gutter"])
      expect(css).toMatch(new RegExp(`--${name}: [\\d.]+(px|rem|ch);`));
  });

  test("reduced motion stops every duration, a new one included", async () => {
    const t = tokens();
    group(t, "duration")["glacial"] = { $type: "duration", $value: { value: 2, unit: "s" } };
    const { css } = await written(t);
    const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
    for (const name of [...Object.keys(group(tokens(), "duration")), "glacial"].filter(
      (k) => !k.startsWith("$"),
    ))
      expect(reduced).toContain(`--duration-${name}: 0ms;`);
  });

  test("an easing curve is written as its four numbers, spelled in full", async () => {
    expect((await written()).css).toContain("--ease-out: cubic-bezier(0.2, 0.7, 0.2, 1);");
  });
});

describe("what the token file may hold", { tags: ["sanity"] }, () => {
  test("each font size's value is its fluid step at the widest window", () => {
    const sizes = group(tokens(), "font", "size");
    const fluid = (sizes["$extensions"] as Record<string, Record<string, unknown>>)[
      "com.markkurtz.fluid"
    ] as { maxBase: number; maxRatio: number; steps: Record<string, number> };
    const off = Object.entries(fluid.steps).filter(([name, step]) => {
      const { value } = (sizes[name] as { $value: { value: number } }).$value;
      return Math.abs(value - fluid.maxBase * fluid.maxRatio ** step) >= 0.005;
    });
    expect(off).toEqual([]);
  });

  test("a font size with no fluid step stops, naming it", async () => {
    const t = tokens();
    group(t, "font", "size")["huge"] = { $type: "dimension", $value: { value: 99, unit: "px" } };
    await expect(written(t)).rejects.toThrow('No fluid step for font size "huge"');
  });

  test("spacing is in px, which is what its rem is worked out from", async () => {
    const t = tokens();
    group(t, "space")["4"] = { $value: { value: 1, unit: "rem" } };
    await expect(written(t)).rejects.toThrow('Space "4" is in rem: spacing is in px');
  });

  test.each(["navy-950", "teal-400", "black"])(
    "the shadow and focus ring name a palette color that is there: without %s it stops",
    async (name) => {
      const t = tokens();
      delete group(t, "color", "palette")[name];
      // No role may name it either, so only the generator's own values are left to.
      for (const mode of ["light", "dark"])
        for (const [role, token] of Object.entries(group(t, "color", mode)))
          if ((token as { $value?: unknown }).$value === `{color.palette.${name}}`)
            group(t, "color", mode)[role] = { $value: "{color.palette.white}" };
      await expect(written(t)).rejects.toThrow(`Unsupported color alias: {color.palette.${name}}`);
    },
  );

  test("a name the formatter can't read stops with its error, naming the file", async () => {
    await expect(written(withColor('a"b', color("#000000")))).rejects.toThrow(
      /^oxfmt failed: tokens\.css: /,
    );
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the checked-in files match the token file", async () => {
    captureConsole();
    expect(await main(true)).toBe(0);
  });

  test("writes with the repo's own line width, not the formatter's default of 80", async () => {
    const { ts } = await written();
    expect(ts.split("\n").some((line) => line.length > 80)).toBe(true);
    expect(ts.split("\n").every((line) => line.length <= 100 || line.startsWith("//"))).toBe(true);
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
    // A second write finds both current and rewrites neither.
    expect(await main(false, dir)).toBe(0);
    expect(printed.log).toEqual([`Wrote ${OUTPUT}`, `Wrote ${OUTPUT_TS}`]);
  });
});
