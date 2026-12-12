// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The client portal's shell: every view starts hidden for the script to choose, the page says it
// needs JavaScript, and a share page has no way to share or see links made.
import { describe, expect, test } from "vitest";
import ClientPortal from "../../../src/components/ClientPortal.astro";
import { renderComponent } from "../../helpers/render";

const html = async (share: boolean): Promise<Document> =>
  new DOMParser().parseFromString(
    await renderComponent(ClientPortal, { share }, share ? "s/" : "clients/"),
    "text/html",
  );

describe("ClientPortal.astro", { tags: ["sanity"] }, () => {
  test("starts with every view hidden, says it needs JavaScript and carries its words", async () => {
    const doc = await html(false);
    const views = [...doc.querySelectorAll<HTMLElement>("[data-view]")];
    expect(views.map((v) => v.dataset["view"])).toEqual([
      "loading",
      "retry",
      "none",
      "list",
      "gallery",
      "links",
    ]);
    expect(views.every((v) => v.hidden)).toBe(true);
    expect(doc.querySelector("noscript")?.textContent).toContain("needs JavaScript");
    const words = JSON.parse(doc.querySelector("#cg-strings")?.textContent ?? "{}") as Record<
      string,
      string
    >;
    expect(words["forget"]).toBe("Forget on this browser");
    expect(words["delete"]).toBe("Delete");
    expect(doc.querySelectorAll("[data-gallery]")).toHaveLength(1);
  });

  test("a share page has no Share, no share sheet and no Links you've made", async () => {
    const doc = await html(true);
    expect(doc.querySelector("[data-portal]")?.getAttribute("data-portal")).toBe("share");
    expect(doc.querySelector("[data-share-view]")).toBeNull();
    expect(doc.querySelector("[data-sheet]")).toBeNull();
    expect(doc.querySelector("[data-open-links]")).toBeNull();
    expect(doc.querySelector("[data-view='list']")).toBeNull();
    expect(doc.querySelector("[data-cg-search]")).not.toBeNull();
    expect(doc.querySelector("[data-filter]")).not.toBeNull();
  });
});
