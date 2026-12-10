// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The one-part line on pages with no page header.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("KickLine", { tags: ["sanity"] }, () => {
  test("shows its words in a named line", async () => {
    const nav = (await mountSample("KickLine.astro")).querySelector("nav") as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe(t("a11y.aboutPage"));
    expect(nav.textContent?.trim()).toBe("Studio · 2024");
  });
});
