// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's style sheets, which the panel puts together into one sheet in its shadow root: a
// class is drawn by one sheet only (so a later sheet can't undo an earlier one's toggles or
// targets), toggles keep the panel's 44px target, a failing count reads in both themes, and high
// contrast still shows which toggles are on.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const PANEL = join(import.meta.dirname, "../../../../src/site/panel");
const SHEETS = [
  "panel.css",
  "fields/fields.css",
  "life/life.css",
  "structure/structure.css",
  "pictures/pictures.css",
  "changed.css",
];

/** Every sheet, the kit's and the screens' own included, for the kit's classes. */
const ALL = [...SHEETS, "kit/kit.css", "structure/sections.css", "places/time.css"];

/** One rule: its selectors, its declarations, and the at-rule it sits in, if any. */
interface Rule {
  readonly sheet: string;
  readonly selectors: readonly string[];
  readonly body: string;
  readonly within?: string;
}

/** A sheet's style rules, one level of at-rules deep. */
const rulesOf = (sheet: string, css: string, within?: string): Rule[] => {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf("{", at);
    if (open < 0) break;
    const prelude = text.slice(at, open).trim();
    let depth = 1;
    let end = open + 1;
    for (; end < text.length && depth > 0; end++) {
      if (text[end] === "{") depth++;
      if (text[end] === "}") depth--;
    }
    const body = text.slice(open + 1, end - 1);
    if (prelude.startsWith("@")) rules.push(...rulesOf(sheet, body, prelude));
    else {
      const selectors = prelude.split(",").map((s) => s.trim());
      rules.push(within ? { sheet, selectors, body, within } : { sheet, selectors, body });
    }
    at = end;
  }
  return rules;
};

const rulesIn = (sheets: readonly string[]): Rule[] =>
  sheets.flatMap((sheet) => rulesOf(sheet, readFileSync(join(PANEL, sheet), "utf8")));
const RULES = rulesIn(SHEETS);
const PLAIN = RULES.filter((r) => !r.within);
const EVERY = rulesIn(ALL).filter((r) => !r.within);

/** The value a rule of this selector gives the property, from the last such rule. */
const valueOf = (selector: string, property: string, rules = PLAIN): string | undefined =>
  rules
    .filter((r) => r.selectors.includes(selector))
    .flatMap((r) =>
      Array.from(r.body.matchAll(new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+)`, "g"))),
    )
    .map((m) => m[1]?.trim())
    .at(-1);

/** The sheets with a rule of this selector, one entry a rule. */
const holding = (selector: string): string[] =>
  PLAIN.filter((r) => r.selectors.includes(selector)).map((r) => r.sheet);

/** The classes on their own that more than one of these sheets draws. */
const drawnTwice = (rules: readonly Rule[]): string[] => {
  const sheetsOf = new Map<string, Set<string>>();
  for (const rule of rules) {
    for (const selector of rule.selectors.filter((s) => /^\.[\w-]+$/.test(s))) {
      sheetsOf.set(selector, (sheetsOf.get(selector) ?? new Set()).add(rule.sheet));
    }
  }
  return [...sheetsOf].filter(([, sheets]) => sheets.size > 1).map(([s]) => s);
};

describe("the panel's style sheets", { tags: ["regression"] }, () => {
  test("a class on its own is drawn by one sheet only", () => {
    expect(drawnTwice(PLAIN)).toEqual([]);
    // No screen's sheet draws a class of the kit's again.
    expect(drawnTwice(EVERY).filter((s) => s.startsWith(".k-"))).toEqual([]);
  });

  test("the hidden words, the chip and the switches each have one rule of their own", () => {
    expect(holding(".vh")).toEqual(["panel.css"]);
    expect(holding(".chip")).toEqual(["panel.css"]);
    // The Draft button, the row's checkbox and a facts field's switch don't share one class.
    expect(holding(".switch")).toEqual([]);
    expect(holding("button.switch")).toEqual(["life/life.css"]);
    expect(holding("label.switch")).toEqual(["structure/structure.css"]);
    expect(holding(".field-switch label")).toEqual(["fields/fields.css"]);
  });

  test("a field's name is as tall as an info mark, so names with and without one line up", () => {
    expect(valueOf(".field-head", "min-height")).toBe(valueOf(".k-tip", "height", EVERY));
  });

  test("a chip keeps the panel's target size", () => {
    expect(valueOf(".chip", "min-height")).toBe("var(--target)");
  });

  test("a picture's and a day's select circle sit in the kit's 24px target", () => {
    expect(valueOf(".pw-select", "width")).toBe("var(--k-target)");
    expect(valueOf(".pw-select", "height")).toBe("var(--k-target)");
    // A small thumbnail moves the label, never shrinks it.
    expect(valueOf(".pw-thumb.sm .pw-select", "width")).toBeUndefined();
  });

  test("a list entry's marks take a line under its title, which keeps the row's width", () => {
    expect(valueOf(".entry-rows .k-row", "flex-wrap")).toBe("wrap");
    expect(valueOf(".entry-rows .k-row-marks", "flex-basis")).toBe("100%");
    // The year and place drop under the title rather than being cut, in line with it.
    expect(valueOf(".entry-rows .k-row-preview", "flex")).toBe("1 0 auto");
    expect(valueOf(".entry-rows .k-row-preview", "max-width")).toBe("100%");
    expect(valueOf(".entry-rows .k-row > .ic:first-child", "position")).toBe("absolute");
  });

  test("the head's menu drops over every bar a screen pins, so each item can be pressed", () => {
    const menu = Number(valueOf(".menu", "z-index"));
    const pinned = EVERY.filter((r) => r.sheet !== "panel.css").flatMap((r) =>
      Array.from(r.body.matchAll(/(?:^|;|\s)z-index:\s*(\d+)/g), (m) => Number(m[1])),
    );
    expect(pinned.length).toBeGreaterThan(0);
    expect(menu).toBeGreaterThan(Math.max(...pinned));
  });

  test("the picture screens' rules name the markup the screens draw", () => {
    // A group's heading is an h3; the value in a cell is a span in its button.
    expect(holding(".pw-group-head h3")).toEqual(["pictures/pictures.css"]);
    expect(holding(".pw-group-head h4")).toEqual([]);
    expect(holding(".pw-cell-edit > span")).toEqual(["pictures/pictures.css"]);
    // Discard reads as one that can't be taken back, in a question with no box of its own.
    expect(valueOf(".pw-link.danger", "color")).toBe("var(--k-red)");
    expect(valueOf(".pw-sure", "border")).toBe("0");
    expect(valueOf(".pw-sure", "padding")).toBe("0");
    // An album's folders are a list with no bullets, and Detach's Undo has its line.
    expect(valueOf(".live-lines", "list-style")).toBe("none");
    expect(holding(".pic-undo")).toEqual(["panel.css"]);
  });

  test("a guess's Keep is a whole target, not a line of small text", () => {
    expect(valueOf(".fill-keep", "min-height")).toBe("var(--k-target)");
    expect(valueOf(".fill-keep", "min-width")).toBe("var(--k-target)");
  });

  test("every class a sheet draws is one the panel's code names", () => {
    const code = readdirSync(PANEL, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => readFileSync(join(PANEL, file), "utf8"))
      .join("\n");
    // Names put together as they are drawn: a recipe's marks, an entry's state.
    const made = /^(cook|state)-/;
    const unused = new Set(
      rulesIn(ALL)
        .flatMap((r) => r.selectors)
        .flatMap((s) => [...s.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] as string))
        .filter(
          (name) => !made.test(name) && !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code),
        ),
    );
    expect([...unused]).toEqual([]);
  });

  test("what is hovered shows on the raised surface in both themes", () => {
    // The site's hover color is the raised surface's own in the dark theme: the panel mixes its
    // own step, and no sheet reaches past it.
    const kit = readFileSync(join(PANEL, "kit/kit.css"), "utf8");
    expect(kit).toMatch(
      /--k-hover: color-mix\(in srgb, var\(--color-ink\) \d+%, var\(--color-surface-raised\)\)/,
    );
    for (const sheet of ALL)
      expect(readFileSync(join(PANEL, sheet), "utf8")).not.toContain("var(--color-surface-hover)");
  });

  test("no text is under 11 px, and a blocked strip's picture shares the strip's own rule", () => {
    const sizes = ALL.flatMap((sheet) =>
      [...readFileSync(join(PANEL, sheet), "utf8").matchAll(/font-size:\s*([\d.]+)(rem|px)/g)].map(
        (m) => ({ sheet, px: Number(m[1]) * (m[2] === "rem" ? 16 : 1) }),
      ),
    );
    expect(sizes.length).toBeGreaterThan(50);
    expect(sizes.filter((size) => size.px < 11)).toEqual([]);
    expect(EVERY.filter((r) => r.selectors.includes(".k-strip-blocked > img"))).toHaveLength(2);
    expect(EVERY.filter((r) => r.selectors.includes(".k-strip > img"))).toHaveLength(2);
  });

  test("a failing count is written in the warning fill's own text color", () => {
    expect(valueOf(".count[data-failed]", "color")).toBe("var(--color-on-warning)");
    expect(valueOf(".count[data-failed]", "background")).toBe("var(--color-warning)");
  });

  test("in high contrast, toggles that are on and a failing count take the system highlight", () => {
    const high = RULES.filter((r) => r.within?.includes("forced-colors: active"));
    const lit = high.filter((r) => r.body.includes("Highlight")).flatMap((r) => r.selectors);
    expect(lit).toEqual(
      expect.arrayContaining([
        '.chip[aria-pressed="true"]',
        "label.chip:has(input:checked)",
        ".count[data-failed]",
        'button.switch[aria-checked="true"] .switch-track',
      ]),
    );
  });
});
