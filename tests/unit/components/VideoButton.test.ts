// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A video that loads YouTube only when pressed: the real thumbnail, and a name that says so.
// Without JavaScript it is a plain link to the video on YouTube.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { fill } from "../../../src/lib/cards";

describe("VideoButton", { tags: ["sanity"] }, () => {
  test("names the video, keeps its id and title for the player, and shows its thumbnail", async () => {
    const b = (
      await mountSample("VideoButton.astro", { title: "A ⟦talk⟧", priority: true })
    ).querySelector("a.video") as HTMLElement;
    expect(b.getAttribute("href")).toBe(`https://www.youtube.com/watch?v=${b.dataset["yt"]}`);
    expect(b.dataset["title"]).toBe("A talk");
    expect(b.getAttribute("aria-label")).toBe(fill("video.play", { title: "A talk" }));
    const img = b.querySelector("img") as HTMLElement;
    expect(img.getAttribute("src")).toContain(b.dataset["yt"]);
    expect(img.getAttribute("fetchpriority")).toBe("high");
  });
});
