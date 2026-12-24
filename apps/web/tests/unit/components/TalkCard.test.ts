// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A talk card, on the sized card base with no frame: its recording, or its picture; the whole card
// follows its link (the recording plays, else the event page opens); a talk with both links its
// event under the venue.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildTalk } from "../../helpers/builders";

const card = async (props: Record<string, unknown>, withId = true): Promise<HTMLElement> =>
  (await mountSample("TalkCard.astro", { talk: buildTalk(props), withId })).querySelector(
    "article.gc--bare",
  ) as HTMLElement;

describe("TalkCard", { tags: ["sanity"] }, () => {
  test("a recorded talk shows its video and no event link", async () => {
    const c = await card({});
    expect(c.id).toBe("a-talk");
    expect(c.querySelector("a.video[data-yt]")?.getAttribute("data-yt")).toBe("abcdefghijk");
    // Its links row holds only where I gave it: no slides, no event page.
    expect(c.querySelector(".talk-event a.chip--role")?.textContent?.trim()).toBe("Red Hat");
    expect(c.querySelectorAll(".talk-event a")).toHaveLength(1);
    // The title plays the same video, and without script leads to it on YouTube.
    const title = c.querySelector(".tile-title a.stretch") as HTMLElement;
    expect(title.hasAttribute("data-plays")).toBe(true);
    expect(title.getAttribute("href")).toBe("https://www.youtube.com/watch?v=abcdefghijk");
  });

  test("a talk with no recording leads to its event from the whole card", async () => {
    const c = await card({ yt: undefined, event: "https://event.test/" }, false);
    expect(c.hasAttribute("id")).toBe(false);
    expect(c.querySelector(".video--event a, a.video")).toBeNull();
    const a = c.querySelector(".tile-title a.stretch") as HTMLElement;
    expect(a.getAttribute("href")).toBe("https://event.test/");
    expect(a.hasAttribute("data-plays")).toBe(false);
    expect(c.querySelector(".talk-event a[rel=noopener]")?.getAttribute("href")).toBe(
      "https://event.test/",
    );
  });

  test("a talk with only slides leads to them; one with nowhere to go is not a link", async () => {
    const pdf = "https://media.example.test/professional/speaking/a-talk/01/0123abcd/deck.pdf";
    const slides = await card({ yt: undefined, slides: pdf });
    expect(slides.querySelector(".tile-title a")?.getAttribute("href")).toBe(pdf);
    expect(slides.querySelector(".talk-soon")).not.toBeNull();
    const none = await card({ yt: undefined });
    expect(none.querySelector(".tile-title a")).toBeNull();
    expect(none.querySelector(".tile-title")?.textContent?.trim()).toBe("A talk");
  });

  test("a keynote shows its video; one with both links its event under the venue", async () => {
    const c = await card({ tier: 1, event: "https://event.test/" });
    expect(c.querySelector("a.video[data-yt] img")).not.toBeNull();
    expect(c.querySelector(".talk-event .ext")).not.toBeNull();
  });
});
