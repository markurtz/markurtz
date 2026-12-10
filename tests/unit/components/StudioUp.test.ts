// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The parent link in Studio titles, relative from any depth.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("StudioUp", { tags: ["sanity"] }, () => {
  test("links Studio relatively", async () => {
    const a = (await mountSample("StudioUp.astro", {}, "studio/a/1/")).querySelector(
      "a.ph-up",
    ) as HTMLElement;
    expect(a.getAttribute("href")).toBe("../../../studio/");
    expect(a.textContent?.trim()).toBe(t("nav.studio"));
  });
});
