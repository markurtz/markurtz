// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dead-style check: every class in a stylesheet matches something the build
// or its source can show.
// @vitest-environment node

import { describe, expect, test } from "vitest";
import {
  TEMPLATED,
  astroText,
  main as deadMain,
  namingText,
  selectorClasses,
  selectorData,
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

  test("an @import ends a prelude, and a rule nested in another's declarations is read too", () => {
    const css =
      '@import "x.css";\n.a { color: x; .b { color: x; } &.e:hover { color: x; } }\n.a.c{}';
    expect([...selectorClasses(css).keys()]).toEqual(["a", "b", "e", "c"]);
  });

  test("a dot or a brace inside a string or an attribute selector is no class and ends nothing", () => {
    const css =
      'a[href$=".pdf"] .a { content: "}.x{"; }\n.b[data-kind="x.y"]::after { content: ".z"; }';
    expect([...selectorClasses(css).keys()]).toEqual(["a", "b"]);
  });

  test("it reads the data attributes selectors name, with their lines", () => {
    const css =
      '.a[data-layout="side"] > [ data-open ] {}\n@media (max-width: 9px) {\n  [data-sel-group] {}\n}\n[aria-hidden] {}';
    expect([...selectorData(css)]).toEqual([
      ["data-layout", 1],
      ["data-open", 1],
      ["data-sel-group", 3],
    ]);
  });

  test("the build ships classes and data attributes from its pages and SVGs, and the strings in its scripts", () => {
    const out = tempDir({
      "index.html": '<p class="a  b" data-open data-kind="x"></p><p class=""></p>',
      "x/i.svg": '<g class="c" data-n="1"/>',
      "s.js": "el.classList.add('d')",
      "other.txt": 'class="e" data-e',
    });
    const found = shipped(out);
    expect([...found.classes].toSorted()).toEqual(["a", "b", "c"]);
    expect([...found.data].toSorted()).toEqual(["data-kind", "data-n", "data-open"]);
    expect(found.scripts).toBe("d\n");
  });

  test("the source is the text code can name a class in: not wording, content, tests or installed packages", () => {
    const dir = tempDir({
      "src/A.astro": "<i class={`dot--${lang}`} />",
      "src/lib/content/load.ts": 'const cls = "from-lib";',
      "src/node_modules/x.js": '"skipped"',
      "src/notes.txt": "skipped",
      "src/README.md": "It's 'skipped' here",
      "src/i18n/ui.ts": 'export const ui = { open: "skipped", note: "skipped" };',
      "src/content/README.md": "skipped",
      "src/content/x.ts": '"skipped"',
      "packages/kit/src/a.ts": 'const cls = "from-package";',
      "packages/kit/tests/a.test.ts": 'expect("skipped")',
    });
    const found = source([`${dir}/src`, `${dir}/packages`]);
    expect(found.text).toContain("dot--${lang}");
    expect(found.text).toContain("from-lib");
    expect(found.text).toContain("from-package");
    expect(found.text).not.toContain("skipped");
  });

  test("in a component, attribute values and expressions name classes; the words between tags don't", () => {
    const code = [
      "---",
      "// It's the card's frontmatter",
      'const cls = "from-front";',
      "---",
      "<!-- a 'hidden' row -->",
      "<p class=\"from-attr\">It's a note the visitor's page shows, isn't it</p>",
      "<Section cls='from-prop' title={t(\"from-call\")} class:list={[base, { wide: isWide }]}>",
      "  {open && <b class={`dot--${x} from-tpl`}>Mark's card</b>}",
      "</Section>",
      "<style>.from-style { color: x; }</style>",
      "<script>el.classList.add('from-script'); // it's a comment</script>",
    ].join("\n");
    const text = astroText(code);
    for (const used of [
      "from-front",
      "from-attr",
      "from-prop",
      "from-call",
      "wide",
      "from-tpl",
      "from-script",
    ])
      expect(text).toContain(used);
    for (const unused of ["note", "hidden", "card", "visitor", "from-style", "comment"])
      expect(text).not.toContain(unused);
    // A component with no frontmatter is all markup.
    expect(astroText("<p class='a'>It's here</p>")).toBe("a");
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
      "src/styles/site/a.css": ".shown {}\n.scripted {}\n.sourced {}\n.dot--rust {}\n.dead {}\n",
      "src/styles/fonts.css": ".skipped {}",
      "src/X.astro": '<b class="sourced" /><i class={`dot--${x}`} />',
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error[0]).toBe(
      "src/styles/site/a.css:5: .dead matches nothing the site or its source shows",
    );
    expect(printed.error).toHaveLength(2);
  });

  test("a template's prefix vouches for nothing: a class in its family is unused unless its value is listed or shown", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": '<a class="btn btn--primary pg-2"></a>',
      "src/styles/a.css":
        ".btn--primary {}\n.btn--light {}\n.pg-2 {}\n.pg-3 {}\n.pg-line {}\n.pg-card-h {}\n.view--grid {}\n.view--rows {}\n.r-60 {}\n.r-wide {}\n",
      "src/Btn.astro": "<a class={`btn btn--${kind} pg-${width} view--${view} r-${rows}`} />",
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error.slice(0, -1).map((line) => line.split(" ")[1])).toEqual([
      ".btn--light",
      ".pg-line",
      ".pg-card-h",
      ".view--rows",
      ".r-wide",
    ]);
  });

  test("every listed family names where its template is, and its values are narrower than any word", () => {
    for (const family of TEMPLATED) {
      expect(family.prefix).toMatch(/-$/);
      expect(family.from).toMatch(/\.(?:ts|astro)\)$/);
      expect(family.values.test("anything-at-all-9")).toBe(false);
    }
  });

  test("a data attribute in a selector is unused unless a page has it or code names it", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": "<p data-shown></p>",
      "out/s.js": 'el.dataset["selGroup"]="1";el.setAttribute("data-set-here","")',
      "src/styles/a.css":
        "[data-shown] {}\n[data-sel-group] {}\n[data-set-here] {}\n[data-in-source] {}\n[data-dead] {}\n",
      "src/X.astro": "<p>data-dead in prose</p>",
      "src/x.ts": 'const key = "data-in-source";',
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error).toEqual([
      "src/styles/a.css:5: [data-dead] matches nothing the site or its source shows",
      expect.stringContaining("1 selector(s) are unused"),
    ]);
  });

  test("a class named like an ordinary word is unused when only wording, content or a page's prose says the word", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": "<p>open the note</p>",
      "src/styles/a.css": ".open {}\n.note {}\n.share {}\n",
      "src/i18n/ui.ts": 'export const ui = { a: "open", b: "note", c: "share" };',
      "src/content/README.md": "It's 'open' and `note`",
      "src/Page.astro": "<p>Mark's note isn't 'open' to share</p>",
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error).toHaveLength(4);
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
