// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A talk card (components map row 7): its recording, or the Speaking cover linking its event; a
// talk with both links its event under the venue.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildTalk } from "../../helpers/builders";
import { eventLabel, fill } from "../../../src/lib/cards";

const card = async (props: Record<string, unknown>, withId = true): Promise<HTMLElement> =>
  (await mountSample("TalkCard.astro", { talk: buildTalk(props), withId })).querySelector(
    "article.talk",
  ) as HTMLElement;

describe("TalkCard", { tags: ["sanity"] }, () => {
  test("a recorded talk shows its video and no event link", async () => {
    const c = await card({});
    expect(c.id).toBe("a-talk");
    expect(c.querySelector("a.video[data-yt]")?.getAttribute("data-yt")).toBe("abcdefghijk");
    expect(c.querySelector(".talk-event")).toBeNull();
  });

  test("a talk with no recording links its event from the cover", async () => {
    const talk = { yt: undefined, event: "https://event.test/" };
    const c = await card(talk, false);
    expect(c.hasAttribute("id")).toBe(false);
    const a = c.querySelector("a.video--event") as HTMLElement;
    expect(a.getAttribute("href")).toBe("https://event.test/");
    expect(a.getAttribute("aria-label")).toBe(
      fill("talk.openEvent", { label: eventLabel(buildTalk(talk)), title: "A talk" }),
    );
    expect(c.querySelector(".talk-event a")?.getAttribute("href")).toBe("https://event.test/");
  });

  test("a keynote shows its video; one with both links its event under the venue", async () => {
    const c = await card({ tier: 1, event: "https://event.test/" });
    expect(c.querySelector("a.video[data-yt] img")).not.toBeNull();
    expect(c.querySelector(".talk-event .ext")).not.toBeNull();
  });
});
