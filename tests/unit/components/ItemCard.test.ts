// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// One list item's card, by kind (components map row 7).
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildPaper, buildPost, buildProject, buildRepo, buildTalk } from "../../helpers/builders";
import { photos } from "../../helpers/components";
import type { Card } from "../../../src/lib/list";

describe("ItemCard", { tags: ["sanity"] }, () => {
  const cards: [string, Card, string][] = [
    ["repo", { kind: "repo", repo: buildRepo({ name: "a-repo" }) }, "a-repo"],
    ["paper", { kind: "paper", paper: buildPaper() }, "A paper"],
    ["talk", { kind: "talk", talk: buildTalk({ title: "A talk" }) }, "A talk"],
    ["project", { kind: "project", project: buildProject() }, "A project"],
    ["studio", { kind: "studio", work: photos }, "An album"],
    ["post", { kind: "post", post: buildPost({ title: "A post" }) }, "A post"],
    ["compact", { kind: "compact", card: { href: "x/", eye: "E", title: "Compact" } }, "Compact"],
    ["small", { kind: "small", card: { href: "x/", eye: "E", title: "Small" } }, "Small"],
  ];

  test.each(cards)("a %s item shows its own card", async (_kind, card, title) => {
    const body = await mountSample("ItemCard.astro", { card });
    expect(body.querySelectorAll("article")).toHaveLength(1);
    expect(body.textContent).toContain(title);
  });

  test("the id can be left off", async () => {
    const body = await mountSample("ItemCard.astro", { card: cards[1]?.[1], withId: false });
    expect(body.querySelector("article")?.hasAttribute("id")).toBe(false);
  });
});
