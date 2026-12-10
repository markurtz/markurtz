// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The external link mark: an arrow hidden from screen readers, and words for them.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("Ext", { tags: ["sanity"] }, () => {
  test("hides the arrow and says where the link goes", async () => {
    const body = await mountSample("Ext.astro");
    expect(body.querySelector(".ext")?.getAttribute("aria-hidden")).toBe("true");
    expect(body.querySelector(".vh")?.textContent).toBe(t("a11y.external"));
  });
});
