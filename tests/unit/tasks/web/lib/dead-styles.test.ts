// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The dead-style check (style pass N-092): every class in a stylesheet matches something the build
// or its source can show.
// @vitest-environment node

import { describe, expect, test } from "vitest";
import {
  main as deadMain,
  selectorClasses,
  shipped,
  source,
} from "../../../../../.config/mise/tasks/web/lib/dead-styles";
import { captureConsole } from "../../../../support/console";
import { tempDir } from "../../../../support/fs";

describe("the dead-style check (style-pass N-092)", { tags: ["sanity"] }, () => {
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

  test("the build ships classes from its pages and SVGs, and the text of its scripts", () => {
    const out = tempDir({
      "index.html": '<p class="a  b"></p><p class=""></p>',
      "x/i.svg": '<g class="c"/>',
      "s.js": "el.classList.add('d')",
      "other.txt": 'class="e"',
    });
    const found = shipped(out);
    expect([...found.classes].toSorted()).toEqual(["a", "b", "c"]);
    expect(found.scripts).toContain("'d'");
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
