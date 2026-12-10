// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The blog (pages map row 5): post cards name where their links go, archived posts have no link,
// archived copies are marked, month-only posts show the month, and three posts are pinned.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../support/pages";

const FILE = "blog/index.astro";

const card = (body: string, title: string): string =>
  new RegExp(
    `<article class="card rc bc">(?:(?!</article>)[\\s\\S])*${title}[\\s\\S]*?</article>`,
  ).exec(body)?.[0] ?? "";

describe("blog/index.astro", { tags: ["sanity"] }, () => {
  test("an archived post is listed with no link and an Archived label", async () => {
    const c = card((await renderRoute(FILE)).body, "Removing Billions of Parameters");
    expect(c).not.toContain("<a ");
    expect(c).toContain(">Archived<");
  });

  test("post cards name where the link goes, mark archived copies and date month-only posts", async () => {
    const { body } = await renderRoute(FILE);
    const archived = card(body, "Part 1: What is Pruning");
    expect(archived).toContain(">Archived<");
    expect(archived).toContain("Read the archived copy");
    expect(archived).toContain(">Neural Magic<");
    expect(card(body, "Sparsifying for Better ResNet-50")).toContain("Read on Medium");
    expect(card(body, "Sparsifying for Better ResNet-50")).toContain(">Mar 2021<");
    expect(card(body, "Landlord wouldn&#39;t let me hang")).toContain("Read on Reddit");
    expect(
      body.match(/<section class="pin-band"[\s\S]*?<\/section>/)?.[0].match(/<article/g),
    ).toHaveLength(3);
  });
});
