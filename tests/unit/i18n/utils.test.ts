// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// N-092: every interface string a page asks for by a built key exists, none is left unused, every
// page has its file, and a string missing in a language falls back to English.
// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";
import { defaultLang, ui, type UiKey } from "../../../src/i18n/ui";
import { langOf, useTranslations } from "../../../src/i18n/utils";
import { content, labels, pageCopy } from "../../../src/lib/content";

const KEYS = new Set(Object.keys(ui[defaultLang]));

describe("interface strings", { tags: ["smoke"] }, () => {
  test("every key built from a label exists", () => {
    const built = [
      ...labels.posts.section.map((s) => `nav.${s}`),
      ...labels.workshop.sub.flatMap((s) => [`sub.${s}`, `workshop.more.${s}`]),
      ...new Set(content.talks.map((k) => `talk.${k.eventKind ?? "event"}`)),
    ];
    expect(built.filter((k) => !KEYS.has(k))).toEqual([]);
  });

  test("every language has only keys English has", () => {
    for (const strings of Object.values(ui))
      expect(Object.keys(strings).filter((k) => !KEYS.has(k))).toEqual([]);
  });

  test("a missing string falls back to English", () => {
    expect(useTranslations()("nav.blog" satisfies UiKey)).toBe("Blog");
    const strings = ui as Record<string, Record<string, string>>;
    strings["xx"] = { "nav.blog": "Blogue" };
    onTestFinished(() => {
      delete strings["xx"];
    });
    const xx = useTranslations("xx" as never);
    expect([xx("nav.blog"), xx("nav.studio")]).toEqual(["Blogue", "Studio"]);
  });

  test.each([
    ["en", "en"],
    ["xx", defaultLang],
    [undefined, defaultLang],
  ])("the language %j is %s", (value, lang) => {
    expect(langOf(value)).toBe(lang);
  });

  test("every string is used: named in the source, or built from one of the known prefixes", () => {
    /** Keys the source builds from a value: `theme.mode.${mode}` and the like. */
    const BUILT = /^(nav|sub|talk|theme\.mode|workshop\.(about|more|to))\./;
    const source = (readdirSync("src", { recursive: true, encoding: "utf8" }) as string[])
      .filter((f) => /\.(ts|astro|js)$/.test(f) && f !== join("i18n", "ui.ts"))
      .map((f) => readFileSync(join("src", f), "utf8"))
      .join("\n");
    const unused = [...KEYS].filter(
      (k) => !BUILT.test(k) && !source.includes(`"${k}"`) && !source.includes(`'${k}'`),
    );
    expect(unused).toEqual([]);
  });

  test("every workshop section has its page file", () => {
    for (const sub of labels.workshop.sub) expect(pageCopy(sub).title).toBeTruthy();
  });

  test("a page without a file fails loudly", () => {
    expect(() => pageCopy("nowhere")).toThrow(/content\/pages\/en\/nowhere\.md/);
  });
});
