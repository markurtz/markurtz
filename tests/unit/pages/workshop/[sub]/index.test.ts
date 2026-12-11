// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Each Workshop section's list.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";

const t = useTranslations();

const FILE = "workshop/[sub]/index.astro";

describe("workshop/[sub]/index.astro", { tags: ["sanity"] }, () => {
  test.each(["builds", "designs"])("%s lists its projects", async (sub) => {
    const { doc } = await renderRoute(FILE, { sub });
    expect(doc.querySelector("[data-list]")).not.toBeNull();
  });

  test("Code, with nothing in it yet, says so, with no search, count or no-matches text", async () => {
    const { doc } = await renderRoute(FILE, { sub: "code" });
    expect(doc.querySelector(".empty-h")?.textContent).toBe("No projects yet. Coming soon.");
    expect(doc.querySelector("[data-list], [data-search], [data-count], [data-empty]")).toBeNull();
    expect(doc.body.textContent).not.toContain(t("list.empty"));
  });
});
