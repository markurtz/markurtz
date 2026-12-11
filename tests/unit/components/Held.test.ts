// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Content text with its held marks shown (components map row 10, 0.1.0 N-140): text is escaped,
// markup is kept.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("Held", { tags: ["sanity"] }, () => {
  test("escapes text and marks what is held", async () => {
    const body = await mountSample("Held.astro", { text: "<b>Plain</b> ⟦held⟧" });
    expect(body.querySelector("b")).toBeNull();
    expect(body.querySelector(".tbd")?.getAttribute("title")).toBe(t("held.title"));
  });

  test("keeps markup it is given as HTML", async () => {
    const body = await mountSample("Held.astro", { html: "<b>Bold</b> ⟦held⟧" });
    expect(body.querySelector("b")?.textContent).toBe("Bold");
    expect(body.querySelector(".tbd")?.textContent).toBe("held");
  });
});
