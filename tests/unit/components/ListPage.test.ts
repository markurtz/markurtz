// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A list page (components map row 6): its header, the list with the page's own words, and the
// header's slots passed through.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { pageCopy } from "../../../src/lib/content";
import { fill } from "../../../src/lib/cards";
import { buildPost } from "../../helpers/builders";

describe("ListPage", { tags: ["sanity"] }, () => {
  test("renders the header, the list and the foot", async () => {
    const body = await mountSample("ListPage.astro");
    expect(body.querySelector("h1")?.textContent).toContain(
      pageCopy("software").title.replace(/[⟦⟧]/g, ""),
    );
    expect(body.querySelector("[data-list]")).not.toBeNull();
    expect(body.lastElementChild?.textContent).toBe("Body");
  });

  test("passes meta and actions on to the header", async () => {
    const body = await mountSample("ListPage.astro", {}, undefined, {
      meta: "<b>Meta</b>",
      actions: "<a>Act</a>",
    });
    expect(body.querySelector(".ph-meta b")?.textContent).toBe("Meta");
    expect(body.querySelector(".actions a")?.textContent).toBe("Act");
  });

  test("a page with no list words falls back to the shared ones", async () => {
    const body = await mountSample("ListPage.astro", {
      copy: { title: "Things" },
      items: [{ card: { kind: "post", post: buildPost() }, year: 2024, text: "a", facets: {} }],
      noCount: true,
      countPlain: true,
    });
    expect(body.querySelector("section.section--list")?.getAttribute("aria-label")).toBe(
      fill("list.label", { title: "Things" }),
    );
    expect(body.querySelector("[data-pinned]")).toBeNull();
    expect(body.querySelector(".empty-h")?.textContent).toBe(t("list.empty"));
  });
});
