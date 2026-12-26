// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A talk card, on the sized card base with no frame: its recording, or its picture; the whole card
// follows its link (the recording plays, else the event page opens); under the venue, who I gave
// it with, then one row of buttons: where I worked, Watch, the slides and the event page.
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
    // Its links row holds where I worked and Watch: no slides, no event page.
    expect(c.querySelector(".talk-event a.chip--role")?.textContent?.trim()).toBe("Red Hat");
    const watch = c.querySelector(".talk-event a.btn[data-plays]") as HTMLElement;
    expect(watch.getAttribute("href")).toBe("https://www.youtube.com/watch?v=abcdefghijk");
    expect(watch.textContent?.trim()).toBe("Watch");
    expect(c.querySelectorAll(".talk-event a")).toHaveLength(2);
    expect(c.querySelector(".talk-with")).toBeNull();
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
    // Its recording is still to come, so its picture says so; its slides get their own button.
    expect(slides.querySelector(".tile-badge")).not.toBeNull();
    expect(slides.querySelector(`.talk-event a.btn[href="${pdf}"]`)).not.toBeNull();
    const none = await card({ yt: undefined });
    expect(none.querySelector(".tile-title a")).toBeNull();
    expect(none.querySelector(".tile-title")?.textContent?.trim()).toBe("A talk");
  });

  test("a keynote shows its video; one with both links its event under the venue", async () => {
    const c = await card({ tier: 1, event: "https://event.test/" });
    expect(c.querySelector("a.video[data-yt] img")).not.toBeNull();
    expect(c.querySelector(".talk-event .ext")).not.toBeNull();
  });

  test("who I gave it with sits on its own line under where it was", async () => {
    const c = await card({ venue: "Red Hat AI Day of Learning · with Megan Flynn" });
    expect(c.querySelector(".tile-desc")?.textContent).toContain("Red Hat AI Day of Learning");
    expect(c.querySelector(".talk-with")?.textContent?.trim()).toBe("With Megan Flynn");
  });

  test("a guessed speaker shows as a held mark, not as raw brackets", async () => {
    const c = await card({ venue: "A meetup · with ⟦Megan Flynn⟧" });
    const who = c.querySelector(".talk-with") as HTMLElement;
    expect(who.textContent?.trim()).toBe("With Megan Flynn");
    expect(who.querySelector(".tbd")?.textContent).toBe("Megan Flynn");
  });
});
