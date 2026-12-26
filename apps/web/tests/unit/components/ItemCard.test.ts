// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One list item's card, by kind.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { buildPaper, buildPost, buildProject, buildRepo, buildTalk } from "../../helpers/builders";
import { photos } from "../../helpers/components";
import type { Card } from "../../../src/lib/list";

describe("ItemCard", { tags: ["sanity"] }, () => {
  const cards: [string, Card, string][] = [
    ["repo", { kind: "repo", repo: buildRepo({ title: "a-repo" }) }, "a-repo"],
    ["paper", { kind: "paper", paper: buildPaper() }, "A paper"],
    ["talk", { kind: "talk", talk: buildTalk({ title: "A talk" }) }, "A talk"],
    ["project", { kind: "project", project: buildProject() }, "A project"],
    ["studio", { kind: "studio", work: photos }, "An album"],
    ["post", { kind: "post", post: buildPost({ title: "A post" }) }, "A post"],
    ["small", { kind: "small", card: { href: "x/", eye: "E", title: "Small" } }, "Small"],
  ];

  test.each(cards)("a %s item shows its own card", async (_kind, card, title) => {
    const body = await mountSample("ItemCard.astro", { card });
    expect(body.querySelectorAll("article")).toHaveLength(1);
    expect(body.textContent).toContain(title);
  });

  test("a small card is one link, under its eyebrow", async () => {
    const card = { kind: "small", card: { href: "x/", eye: "2026", title: "Small" } };
    const small = (await mountSample("ItemCard.astro", { card })).querySelector(".sc");
    expect(small?.querySelector(".eyebrow")?.textContent?.trim()).toBe("2026");
    expect(small?.querySelector("h3 a")?.getAttribute("href")).toBe("x/");
  });
});
