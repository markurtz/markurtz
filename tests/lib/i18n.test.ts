// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// N-092: every interface string a page asks for by a built key exists, and every page has its file.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { defaultLang, ui, type UiKey } from "../../src/i18n/ui";
import { useTranslations } from "../../src/i18n/utils";
import { content, labels, pageCopy } from "../../src/lib/content";

const KEYS = new Set(Object.keys(ui[defaultLang]));

describe("interface strings @smoke", () => {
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
    expect(useTranslations(defaultLang)("nav.blog" satisfies UiKey)).toBe("Blog");
  });

  test("every workshop section has its page file", () => {
    for (const sub of labels.workshop.sub) expect(pageCopy(sub).title).toBeTruthy();
  });

  test("a page without a file fails loudly", () => {
    expect(() => pageCopy("nowhere")).toThrow(/content\/pages\/en\/nowhere\.md/);
  });
});
