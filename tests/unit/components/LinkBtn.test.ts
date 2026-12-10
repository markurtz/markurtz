// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The three buttons on every Studio photo and film (components map row 7): Copy link, Embed with
// its frame, and More with the page, credit and local link.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { creditLine, embedFrame } from "../../../src/lib/gallery";

describe("LinkBtn", { tags: ["sanity"] }, () => {
  test("copies the page, an embed frame, and gives More what it needs", async () => {
    const [copy, embed, more] = [
      ...(await mountSample("LinkBtn.astro")).querySelectorAll("button"),
    ] as HTMLElement[];
    expect(copy?.dataset["copy"]).toBe("https://markurtz.com/x/");
    expect(copy?.getAttribute("aria-label")).toBe("Copy link to Photo 1");
    expect(embed?.dataset["copy"]).toBe(
      embedFrame("https://markurtz.com/embed/x/", "Photo 1", 16 / 9),
    );
    expect(more?.dataset["page"]).toBe("https://markurtz.com/x/");
    expect(more?.dataset["local"]).toBe("x/");
    expect(more?.dataset["credit"]).toBe(creditLine("Photo 1", false, "https://markurtz.com/x/"));
  });

  test("a film's buttons use its title and ratio, and with no local page More has none", async () => {
    const body = await mountSample("LinkBtn.astro", {
      film: true,
      title: "The film",
      ratio: 2,
      cls: "on-film",
      local: "",
    });
    expect(body.querySelector(".tile-acts")?.className).toBe("tile-acts on-film");
    const [, embed, more] = [...body.querySelectorAll("button")] as HTMLElement[];
    expect(embed?.dataset["copy"]).toBe(embedFrame("https://markurtz.com/embed/x/", "The film", 2));
    expect(more?.hasAttribute("data-local")).toBe(false);
    expect(more?.dataset["credit"]).toBe(creditLine("The film", true, "https://markurtz.com/x/"));
  });
});
