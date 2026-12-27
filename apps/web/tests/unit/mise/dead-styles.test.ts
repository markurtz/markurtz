// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The dead-style check: every class in a stylesheet matches something the build
// or its source can show.
// @vitest-environment node

import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { main as deadMain } from "../../../.mise/lib/dead-styles";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir } from "@markurtz/testing/fs";

/** What the check calls unused in a site with these files: each selector's stylesheet line and name. */
const unusedIn = (
  css: string,
  files: Readonly<Record<string, string>> = {},
): [number, string][] => {
  const printed = captureConsole();
  const dir = tempDir({ "out/index.html": "", "src/styles/a.css": css, ...files });
  const code = deadMain("out", dir);
  const found = printed.error.flatMap((line): [number, string][] => {
    const m = /^src\/styles\/a\.css:(\d+): (\S+) matches nothing/.exec(line);
    return m ? [[Number(m[1]), m[2] ?? ""]] : [];
  });
  expect(code).toBe(found.length > 0 ? 1 : 0);
  return found;
};

/** Of these names, the ones the check finds used in a site with these files. */
const used = (names: readonly string[], files: Readonly<Record<string, string>>): string[] => {
  const unused = new Set(
    unusedIn(names.map((name) => `${name} {}`).join("\n"), files).map(([, name]) => name),
  );
  return names.filter((name) => !unused.has(name)).toSorted();
};

/** The classes a file of code names, out of every word it holds. */
const classesOf = (file: string, code: string): string[] =>
  used(
    [...new Set(code.match(/(?<![\w-])-?[A-Za-z_][\w-]*/g))].map((word) => `.${word}`),
    { [file]: code },
  ).map((name) => name.slice(1));

/** Each of these as a data attribute's selector. */
const data = (...names: string[]): string[] => names.map((name) => `[data-${name}]`);

describe("the dead-style check", { tags: ["sanity"] }, () => {
  test("it reads the classes in selectors, not in declarations or at-rule preludes", () => {
    const css =
      "/* .note */\n.a .b:not(.c) { width: 0.5em; }\n@media (min-width: 1.5em) {\n  .d { color: red; }\n}\n";
    expect(unusedIn(css)).toEqual([
      [2, ".a"],
      [2, ".b"],
      [2, ".c"],
      [4, ".d"],
    ]);
  });

  test("an @import ends a prelude, and a rule nested in another's declarations is read too", () => {
    const css =
      '@import "x.css";\n.a { color: x; .b { color: x; } &.e:hover { color: x; } }\n.a.c{}';
    expect(unusedIn(css)).toEqual([
      [2, ".a"],
      [2, ".b"],
      [2, ".e"],
      [3, ".c"],
    ]);
  });

  test("a dot or a brace inside a string or an attribute selector is no class and ends nothing", () => {
    const css =
      'a[href$=".pdf"] .a { content: "}.x{"; }\n.b[data-kind="x.y"]::after { content: ".z"; }';
    expect(unusedIn(css)).toEqual([
      [1, ".a"],
      [2, ".b"],
      [2, "[data-kind]"],
    ]);
  });

  test("it reads the data attributes selectors name, with their lines", () => {
    const css =
      '.a[data-layout="side"] > [ data-open ] {}\n@media (max-width: 9px) {\n  [data-sel-group] {}\n}\n[aria-hidden] {}';
    expect(unusedIn(css)).toEqual([
      [1, ".a"],
      [1, "[data-layout]"],
      [1, "[data-open]"],
      [3, "[data-sel-group]"],
    ]);
  });

  test("the build ships classes and data attributes from its pages and SVGs, and the classes and strings of its scripts", () => {
    const names = [".a", ".b", ".c", ".d", ".e", ...data("open", "kind", "n", "d", "e")];
    expect(
      used(names, {
        "out/index.html": '<p class="a  b" data-open data-kind="x"></p><p class=""></p>',
        "out/x/i.svg": '<g class="c" data-n="1"/>',
        "out/s.js": "el.classList.add('d')",
        "out/other.txt": 'class="e" data-e',
      }),
    ).toEqual([".a", ".b", ".c", ".d", ...data("d", "kind", "n", "open")]);
  });

  test("the source is its code: not wording, content, tests or installed packages", () => {
    const dir = tempDir({
      "apps/web/out/index.html": "",
      "apps/web/src/styles/a.css": [
        ".from-lib",
        ...data("in-astro", "from-lib", "from-package", "skipped"),
      ]
        .map((name) => `${name} {}`)
        .join("\n"),
      "apps/web/src/A.astro": "<i title={`data-in-astro ${lang}`} />",
      "apps/web/src/lib/content/load.ts": 'const name = "data-from-lib from-lib";',
      "apps/web/src/node_modules/x.js": '"data-skipped"',
      "apps/web/src/notes.txt": "data-skipped",
      "apps/web/src/README.md": "It's 'data-skipped' here",
      "apps/web/src/i18n/ui.ts": 'export const ui = { open: "data-skipped", note: "skipped" };',
      "apps/web/src/content/README.md": "data-skipped",
      "apps/web/src/content/x.ts": '"data-skipped"',
      "packages/kit/src/a.ts": 'const name = "data-from-package";',
      "packages/kit/tests/a.test.ts": 'expect("data-skipped")',
    });
    const printed = captureConsole();
    expect(deadMain("out", join(dir, "apps/web"))).toBe(1);
    // A string that sits in no class context names no class.
    expect(printed.error.slice(0, -1).map((line) => line.split(" ")[1])).toEqual([
      ".from-lib",
      "[data-skipped]",
    ]);
  });

  test("in a component, attribute values and expression strings are its text; the words between tags aren't", () => {
    const code = [
      "---",
      "// It's the card's frontmatter",
      'const cls = "data-from-front";',
      "---",
      "<!-- a 'hidden' row -->",
      "<p class=\"data-from-attr\">It's a note the visitor's page shows, isn't it</p>",
      "<Section data-x='data-from-prop' title={t(\"data-from-call\")}>",
      "  {open && <b>Mark's card</b>}",
      "</Section>",
      "<style>.data-from-style { color: x; }</style>",
      "<script>el.dataset['data-from-script'] = '1'; // it's a comment</script>",
    ].join("\n");
    const named = data("from-front", "from-attr", "from-prop", "from-call", "from-script");
    const not = data("note", "hidden", "card", "visitor", "from-style", "comment");
    expect(used([...named, ...not], { "src/X.astro": code })).toEqual(named.toSorted());
    // A component with no frontmatter is all markup.
    expect(used(data("a", "here"), { "src/X.astro": "<p class='a'>It's here</p>" })).toEqual(
      data("a"),
    );
  });

  test("a component names a class in a class attribute, a class expression and a name that expression uses", () => {
    const code = [
      "---",
      'const base = wide ? "card card--wide" : "card";',
      'const kind = "note";',
      'const label = t("open");',
      "---",
      '<p class="from-attr" data-kind="film" title="map">A light note</p>',
      "<Tile cls='from-prop' rowClass=\"from-row\" kind={kind} />",
      "<Section class:list={[base, { on: isOn, 'is-wide': wide }, more && \"from-list\"]}>",
      '  <b class={`dot dot--${x} tail${lead ? " lead" : ""}`}>{label}</b>',
      "</Section>",
      "<script>el.classList.add('from-script');</script>",
    ].join("\n");
    expect(classesOf("src/X.astro", code)).toEqual([
      "card",
      "card--wide",
      "dot",
      "from-attr",
      "from-list",
      "from-prop",
      "from-row",
      "from-script",
      "is-wide",
      "lead",
      "on",
      "tail",
    ]);
  });

  test("code names a class only in a class property, a classList call, a selector or markup in a string", () => {
    const code = [
      'el.className = on ? "a1 a2" : "a3";',
      'box.classList.toggle("b1", open === "closed");',
      'row?.classList.add("b2", STATE);',
      'const STATE = "b3";',
      'tip.setAttribute("class", "c1");',
      'const tpl = `<span class="d1 d2">${open}</span>`;',
      'const html = "<i class=\\"d3\\"></i>";',
      'document.querySelector("li.e1 > a.e2");',
      'closest(event, "dialog.e3");',
      'const PICS = ".f1 img, :not(.f2) > .f3.f4";',
      "const made = `.g1 .g2--${kind} .g3`;",
      'export const gridClass = (r: number): string => `h1 ${r < 1 ? "h2" : "h3"}`;',
      "const props = { class: 'i1', rowClass: \"i2\" };",
    ].join("\n");
    expect(classesOf("src/x.ts", code)).toEqual(
      [
        ["a1", "a2", "a3", "b1", "b2", "b3", "c1"],
        ["d1", "d2", "d3", "e1", "e2", "e3", "f1", "f2", "f3", "f4"],
        ["g1", "g3", "h1", "h2", "h3", "i1", "i2"],
      ].flat(),
    );
  });

  test("a string that is no class context names no class, whatever word it holds", () => {
    const code = [
      "// .note: open the card",
      "/* a .closed card */",
      'if (block.type === "note") el.dataset["open"] = "film";',
      'const ORDER = ["system", "light", "dark"] as const;',
      'el.setAttribute("aria-label", "Close the map");',
      'const file = "viewer.js.map";',
      'const site = "https://markurtz.com/studio.search";',
      'label.textContent = "Sort. Filter .5 more...";',
      'button.addEventListener("click", close);',
      'if (el.className === "grid") return;',
      "const quote = /[.\"'`]can/g;",
      // A name that is compared, or that fills a template, stands for no class of its own.
      'ul.className = view === "rc" ? "" : `v--${view}`;',
      'const view = list.dataset["view"] ?? "grid";',
      // The code a template holds is code, not a selector.
      "const sh = `${names\n  .filter((n) => n)\n  .map((n) => n)}`;",
    ].join("\n");
    expect(classesOf("src/x.ts", code)).toEqual([]);
  });

  test("the strings of code are read past comments and regular expressions", () => {
    const code = [
      "// note: open the card",
      "<!-- the hidden row -->",
      "const quote = /[\"'`]/g; // a regular expression with quotes in it",
      'const slash = /a\\/b"c/; // an escaped slash inside one',
      "const open = 1 / 2; // division isn't a regular expression",
      'el.dataset["data-is-open"] = `a ${b ? `c ${"d"}` : ""} tail`;',
      "label: 'esc\\'aped'",
    ].join("\n");
    const named = data("is-open", "tail", "esc");
    const not = data("note", "hidden", "division", "regular");
    expect(used([...named, ...not], { "src/x.ts": code })).toEqual(named.toSorted());
  });

  test.each([
    ["a // tail", []],
    ["a /* tail", []],
    ["a <!-- tail", []],
    ['a "tail', data("tail")],
    ["a `b ${c", data("b", "c")],
  ])("unclosed, %j ends at the end of the file", (code, want) => {
    expect(used(data("a", "b", "c", "tail"), { "src/x.ts": code })).toEqual(want);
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
      "out/s.js": "el.classList.toggle('scripted')",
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

  test.each([
    ["r-", "16"],
    ["pg-", "3"],
    ["smap-r--", "2"],
    ["cg-blk--", "note"],
    ["dot--", "rust"],
    ["status--", "active"],
    ["hdr-", "full"],
    ["view--", "grid"],
  ])(
    "%s vouches for a value its template makes, such as %s, and for no other word",
    (prefix, value) => {
      const words = [value, "anything-at-all-9", "zzz", "neverused"].map((w) => `.${prefix}${w}`);
      expect(used(words, {})).toEqual([`.${prefix}${value}`]);
    },
  );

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

  test("a class named like an ordinary word is unused when code only holds the word as a key or a value", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "out/index.html": '<p class="shown" data-open></p>',
      "out/s.js": 'if(b.type==="note")e.dataset.open="1";var o=["system","light","dark"];',
      "src/styles/a.css": ".shown {}\n.open {}\n.note {}\n.light {}\n.map {}\n.on {}\n",
      "src/more.ts": 'el.dataset["open"] = String(type === "note");\nconst file = "a.js.map";',
      "src/list.ts": 'row.classList.toggle("on", shown);',
    });
    expect(deadMain("out", dir)).toBe(1);
    expect(printed.error.slice(0, -1).map((line) => line.split(" ")[1])).toEqual([
      ".open",
      ".note",
      ".light",
      ".map",
    ]);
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
