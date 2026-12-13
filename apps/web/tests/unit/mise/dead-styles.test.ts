// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dead-style check: every class in a stylesheet matches something the build
// or its source can show.
// @vitest-environment node

import { describe, expect, test } from "vitest";
import {
  main as deadMain,
  namingText,
  selectorClasses,
  shipped,
  source,
} from "../../../.mise/lib/dead-styles";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir } from "@markurtz/testing/fs";

describe("the dead-style check", { tags: ["sanity"] }, () => {
  test("it reads the classes in selectors, not in declarations or at-rule preludes", () => {
    const css =
      "/* .note */\n.a .b:not(.c) { width: 0.5em; }\n@media (min-width: 1.5em) {\n  .d { color: red; }\n}\n";
    expect([...selectorClasses(css).keys()]).toEqual(["a", "b", "c", "d"]);
    expect(selectorClasses(css).get("d")).toBe(4);
  });

  test("an @import ends a prelude, and a nested rule inside declarations isn't read", () => {
    const css = '@import "x.css";\n.a { .b { color: x; } }\n.a.c{}';
    expect([...selectorClasses(css).keys()]).toEqual(["a", "c"]);
  });

  test("the build ships classes from its pages and SVGs, and the strings in its scripts", () => {
    const out = tempDir({
      "index.html": '<p class="a  b"></p><p class=""></p>',
      "x/i.svg": '<g class="c"/>',
      "s.js": "el.classList.add('d')",
      "other.txt": 'class="e"',
    });
    const found = shipped(out);
    expect([...found.classes].toSorted()).toEqual(["a", "b", "c"]);
    expect(found.scripts).toBe("d\n");
  });

  test("the source is every source file's text, and template prefixes such as dot--", () => {
    const dir = tempDir({
      "src/A.astro": "<i class={`dot--${lang}`} />",
      "src/node_modules/x.js": "skipped",
      "src/notes.txt": "skipped",
    });
    const found = source([`${dir}/src`]);
    expect(found.prefixes).toEqual(["dot--"]);
    expect(found.text).not.toContain("skipped");
  });

  test("only strings, class expressions and class attributes name a class", () => {
    const code = [
      "// note: open the card",
      "/* a closed card */",
      "<!-- the hidden row -->",
      "const quote = /[\"'`]/g; // a regular expression with quotes in it",
      'const slash = /a\\/b"c/; // an escaped slash inside one',
      "const open = 1 / 2; // division isn't a regular expression",
      'el.classList.add("is-open");',
      'const tpl = `<span class="tbd">${open}</span>`;',
      "<p class:list={[base, { wide: isWide }]}>The card</p>",
      "<i class={`dot dot--${x}`} />",
      "label: 'esc\\'aped'",
    ].join("\n");
    const text = namingText(code);
    for (const used of ["is-open", "tbd", "wide", "dot", "esc"]) expect(text).toContain(used);
    for (const unused of ["note", "closed", "hidden", "division", "The card"])
      expect(text).not.toContain(unused);
  });

  test("an unclosed comment or string ends at the end of the file", () => {
    expect(namingText("a // tail")).toBe("");
    expect(namingText("a /* tail")).toBe("");
    expect(namingText("a <!-- tail")).toBe("");
    expect(namingText('a "tail')).toBe("tail");
  });

  test("a class named only in a comment, in prose or by a variable is unused", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": '<p class="shown">note</p>',
      "out/s.js": "var open=!0;",
      "src/styles/a.css": ".shown {}\n.note {}\n.open {}\n",
      "src/X.astro": "---\n// the note\n---\n<p>A note</p>",
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error.slice(0, 2)).toEqual([
      "src/styles/a.css:2: .note matches nothing the site or its source shows",
      "src/styles/a.css:3: .open matches nothing the site or its source shows",
    ]);
  });

  test("each unused class fails, naming its stylesheet and line", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": '<p class="shown"></p>',
      "out/s.js": "toggle('scripted')",
      "src/styles/site/a.css": ".shown {}\n.scripted {}\n.sourced {}\n.dot--x {}\n.dead {}\n",
      "src/styles/tokens.css": ".skipped {}",
      "src/X.astro": '<b class="sourced" /><i class={`dot--${x}`} />',
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error[0]).toBe(
      "src/styles/site/a.css:5: .dead matches nothing the site or its source shows",
    );
    expect(printed.error).toHaveLength(2);
  });

  test("a site that uses every class passes", () => {
    captureConsole();
    const dir = tempDir({
      "out/index.html": '<p class="a"></p>',
      "src/styles/a.css": ".a {}",
    });
    expect(deadMain("out", dir)).toBe(0);
  });
});
