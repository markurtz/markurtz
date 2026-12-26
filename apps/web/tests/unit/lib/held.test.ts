// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import * as fc from "fast-check";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { esc } from "../../../src/lib/html";
import { findHeld, hasHeld, heldPattern, markHeld, unmark } from "../../../src/lib/held";

describe("held marks, shown in PR and dev builds", { tags: ["sanity"] }, () => {
  test("unmark keeps a guess's words and drops a missing fact", () => {
    expect(unmark("Built from ⟦raw lumber⟧ in ⟦2022⟧.")).toBe("Built from raw lumber in 2022.");
    expect(unmark("Six years [confirm: dates] at Neural Magic")).toBe("Six years at Neural Magic");
  });

  test("markHeld shows both marks in text and plain words in attributes and the title", () => {
    const html = markHeld(
      '<title>⟦Mark⟧</title><img alt="⟦A boat⟧"><p>⟦Guess⟧ and [confirm year]</p>',
    );
    expect(html).toContain("<title>Mark</title>");
    expect(html).toContain('alt="A boat"');
    expect(html).toContain('<span class="tbd" title="Placeholder: held for launch">Guess</span>');
    expect(html).toContain('<span class="tbd tbd--ask">[confirm year]</span>');
  });

  test.each([
    ["[confirm year] built", '<span class="tbd tbd--ask">[confirm year]</span> built'],
    ["([confirm year])", '(<span class="tbd tbd--ask">[confirm year]</span>)'],
    ["Built [confirm year]", 'Built <span class="tbd tbd--ask">[confirm year]</span>'],
    ["Built\n[confirm year]", 'Built\n<span class="tbd tbd--ask">[confirm year]</span>'],
  ])("a missing fact in %j keeps the space it had in front and gains none", (text, html) => {
    expect(markHeld(text)).toBe(html);
  });

  test("a script's and a style's text is code: marks in it are left as written", () => {
    const page =
      '<p>⟦Guess⟧</p><script type="application/json">{"a":"⟦one⟧ [confirm two]"}</script>' +
      '<style>.a::after{content:"⟦x⟧"}</style><p>[confirm three]</p>';
    const html = markHeld(page);
    expect(html).toContain('<script type="application/json">{"a":"⟦one⟧ [confirm two]"}</script>');
    expect(html).toContain('<style>.a::after{content:"⟦x⟧"}</style>');
    expect(html).toContain('<span class="tbd" title="Placeholder: held for launch">Guess</span>');
    expect(html).toContain('<p><span class="tbd tbd--ask">[confirm three]</span></p>');
  });

  test("findHeld names the line and kind of every mark", () => {
    expect(findHeld("a.yaml", "x: ⟦one⟧\ny: fine\nz: [confirm two] ⟦three⟧")).toEqual([
      { file: "a.yaml", line: 1, text: "⟦one⟧", kind: "guess" },
      { file: "a.yaml", line: 3, text: "[confirm two]", kind: "confirm" },
      { file: "a.yaml", line: 3, text: "⟦three⟧", kind: "guess" },
    ]);
  });
});

describe("heldPattern and hasHeld", { tags: ["regression"] }, () => {
  test("each use gets its own pattern, so a second search starts at the start", () => {
    const a = heldPattern();
    expect(a.test("⟦x⟧")).toBe(true);
    expect(heldPattern()).not.toBe(a);
    expect(heldPattern().lastIndex).toBe(0);
    expect([hasHeld("⟦x⟧"), hasHeld("⟦x⟧"), hasHeld("plain")]).toEqual([true, true, false]);
  });

  test("the guess marker's label is escaped for its attribute", async () => {
    vi.doMock("../../../src/i18n/utils.ts", () => ({
      useTranslations: () => () => "Held \"for\" <launch> & 'now'",
    }));
    onTestFinished(() => {
      vi.doUnmock("../../../src/i18n/utils.ts");
      vi.resetModules();
    });
    vi.resetModules();
    const held = await import("../../../src/lib/held");
    document.body.innerHTML = held.markHeld("<p>⟦Guess⟧</p>");
    const span = document.querySelector(".tbd");
    expect(span?.getAttribute("title")).toBe("Held \"for\" <launch> & 'now'");
    expect(span?.textContent).toBe("Guess");
  });
});

describe("held marks, for any text", { tags: ["sanity"] }, () => {
  const plainText = fc.string().filter((s) => !/[⟦⟧]|\[confirm/.test(s));

  test("text with no mark passes through both unchanged", () => {
    fc.assert(
      fc.property(plainText, (s) => {
        expect(unmark(s)).toBe(s);
        expect(markHeld(esc(s))).toBe(esc(s));
      }),
    );
  });

  test("a guess keeps its words, and shown marks never let markup through", () => {
    fc.assert(
      fc.property(
        plainText.filter((s) => s.length > 0),
        (s) => {
          expect(unmark(`⟦${s}⟧`)).toBe(s);
          expect(markHeld(esc(`⟦${s}⟧`))).not.toMatch(/<(?!\/?span\b)/);
        },
      ),
    );
  });
});
