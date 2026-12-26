// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Every interface string a page asks for by a built key exists, none is left unused, every
// page has its file, and a string missing in a language falls back to English.
// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, onTestFinished, test } from "vitest";
import { defaultLang, ui, type UiKey } from "../../../src/i18n/ui";
import { langOf, useTranslations } from "../../../src/i18n/utils";
import { content, labels, pageCopy } from "../../../src/lib/content";
import { SEARCH_GROUPS } from "../../../src/lib/search";
import { FACETS } from "../../../src/scripts/clients/filter";

const KEYS = new Set(Object.keys(ui[defaultLang]));

const upper = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * The keys the source builds from a value, each from the list its code goes through: the theme
 * button's modes (scripts/theme.ts), the search panel's sections, a project's views, a talk's
 * event link (lib/cards.ts), and the client page's download sizes, filters and share sheet
 * (components/ClientPortal.astro, scripts/clients/share.ts).
 */
const BUILT = new Set([
  ...["system", "light", "dark"].map((m) => `theme.mode.${m}`),
  ...SEARCH_GROUPS.map((g) => `search.group.${g}`),
  ...labels.projects.sub.map((s) => `lab.about.${s}`),
  ...["event", "session", "episode", "post"].map((k) => `talk.${k}`),
  ...["share", "screen", "print"].flatMap((d) =>
    // A print file has no HDR form, so no words for one.
    [`dl.${d}`, `dl.${d}.help`, ...(d === "print" ? [] : [`dl.${d}.help.hdr`])].map(
      (k) => `words.clients.${k}`,
    ),
  ),
  ...FACETS.map((f) => `words.clients.facet${upper(f)}`),
  ...["N", "One"].flatMap((n) => [`words.clients.share${n}`, `words.clients.sheet${n}`]),
]);

describe("interface strings", { tags: ["smoke"] }, () => {
  test("every key built from a label exists", () => {
    const built = [
      ...labels.posts.section.map((s) => `nav.${s}`),
      ...labels.projects.sub.map((s) => `lab.about.${s}`),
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

  test("every string is used: named in the source, or built from a list that has it", () => {
    const src = fileURLToPath(new URL("../../../src", import.meta.url));
    const source = (readdirSync(src, { recursive: true, encoding: "utf8" }) as string[])
      .filter((f) => /\.(ts|astro|js)$/.test(f) && f !== join("i18n", "ui.ts"))
      .map((f) => readFileSync(join(src, f), "utf8"))
      .join("\n");
    const named = (k: string): boolean => source.includes(`"${k}"`) || source.includes(`'${k}'`);
    /**
     * A page's fixed words are asked for by the part after `words.<page>.`: as a string, or as a
     * name taken out of the page's words (`{ what, why }`, `words.why`).
     */
    const asked = (k: string): boolean => {
      const short = k.split(".").slice(2).join(".");
      return named(short) || new RegExp(`[.{,]\\s*${short}\\b`).test(source);
    };
    const unused = [...KEYS].filter(
      (k) => !BUILT.has(k) && !named(k) && !(k.startsWith("words.") && asked(k)),
    );
    expect(unused).toEqual([]);
  });

  test("every key a list builds exists, and the list still builds it", () => {
    expect([...BUILT].filter((k) => !KEYS.has(k))).toEqual([]);
    // A family's keys are all built: one more, with no entry in its list, is a string no page shows.
    const families = /^(?:theme\.mode|search\.group|lab\.about|words\.clients\.facet[A-Z])/;
    expect([...KEYS].filter((k) => families.test(k) && !BUILT.has(k))).toEqual([]);
  });

  test("every Lab list has its page file", () => {
    for (const list of ["projects", "recipes", "experiments"])
      expect(pageCopy(list).title).toBeTruthy();
  });

  test("a page without a file fails loudly", () => {
    expect(() => pageCopy("nowhere")).toThrow(/"nowhere" is none of the site's own pages/);
  });
});
