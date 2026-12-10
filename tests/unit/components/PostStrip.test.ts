// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The blog strip at a section's foot: the section's posts first, linking the blog.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { stripPosts } from "../../../src/lib/cards";

describe("PostStrip", { tags: ["sanity"] }, () => {
  test.each([
    ["workshop", undefined],
    ["professional", "research"],
  ])("%s / %s shows its strip and links the blog", async (section, sub) => {
    const body = await mountSample("PostStrip.astro", { section, sub }, "workshop/");
    expect(body.querySelector("h2")?.textContent?.trim()).toBe(t("strip.title"));
    expect(body.querySelectorAll(".hm-c")).toHaveLength(stripPosts(section, sub).length);
    expect(body.querySelector("a.more")?.getAttribute("href")).toBe("../blog/");
  });
});
