// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Each kind of record as a list item: its card, the words search matches and its filter values.
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import { pageContext } from "../../../src/lib/html";
import {
  NOT_PUBLIC,
  postItems,
  researchItems,
  softwareItems,
  studioItems,
  talkItems,
  workshopItems,
} from "../../../src/lib/items";
import { buildPost } from "../../support/builders";

const ctx = pageContext("professional/");

describe("softwareItems", { tags: ["sanity"] }, () => {
  test("one item per repo; a closed one is also not public", () => {
    const items = softwareItems();
    expect(items).toHaveLength(content.software.length);
    content.software.forEach((r, i) => {
      expect(items[i]?.facets["kind"]).toEqual(r.closed ? [r.kind, NOT_PUBLIC] : [r.kind]);
      expect(items[i]?.text).toContain(r.name);
    });
  });
});

describe("researchItems", { tags: ["sanity"] }, () => {
  test("each entry's kind facet, and a link or its own anchor", () => {
    const items = researchItems(ctx);
    const kinds = new Set(items.flatMap((i) => i.facets["kind"] ?? []));
    for (const kind of kinds)
      expect(["patent", "report", "preprint", "conference"]).toContain(kind);
    // A paper with no link opens its own entry; one with a link goes there.
    const wrong = content.research.filter((p, i) => {
      const card = (items[i]?.compact as { card: { href: string } } | undefined)?.card;
      return (card?.href === `#${p.id}`) !== !p.links[0];
    });
    expect(wrong.map((p) => p.id)).toEqual([]);
  });

  test.each([
    [{ kind: "Patent", venue: "Granted patent" }, "patent"],
    [{ kind: "Report", venue: "WPI" }, "report"],
    [{ kind: "Paper", venue: "arXiv" }, "preprint"],
    [{ kind: "Paper", venue: "ICML 2020" }, "conference"],
  ])("%j is a %s", async (fields, kind) => {
    const { withRecords } = await import("../../support/content");
    const items = await withRecords(
      {
        research: [
          {
            id: "extra",
            title: "Extra",
            authors: "M. Kurtz",
            year: 2020,
            tags: [],
            org: "red-hat",
            links: [],
            order: 9001,
            ...fields,
          },
        ],
      },
      () => import("../../../src/lib/items"),
    );
    const item = items.researchItems(ctx).find((i) => i.text.startsWith("Extra"));
    expect(item?.facets["kind"]).toEqual([kind]);
    expect(
      (item?.compact as { card: { href: string; external: boolean } } | undefined)?.card,
    ).toMatchObject({
      href: "#extra",
      external: false,
    });
  });
});

describe("talkItems, workshopItems and studioItems", { tags: ["sanity"] }, () => {
  test("one item each, with their filter values", () => {
    expect(talkItems().map((i) => i.facets["role"])).toEqual(content.talks.map((k) => [k.org]));
    const projects = workshopItems(ctx);
    expect(projects.every((i) => (i.facets["status"]?.length ?? 0) === 1)).toBe(true);
    expect(workshopItems(ctx, [])).toEqual([]);
    const icons = studioItems(ctx).map(
      (i) => (i.compact as { card: { iconName: string } }).card.iconName,
    );
    expect(icons).toEqual(content.studio.map((s) => (s.film || s.yt ? "film" : "camera")));
  });

  test("a project with no badge is finished", () => {
    const w = content.workshop.find((p) => !p.badge);
    expect(w && workshopItems(ctx, [w])[0]?.facets["status"]).toEqual(["Finished"]);
  });
});

describe("postItems", { tags: ["sanity"] }, () => {
  test("a hosted post is here; an external one names its source", () => {
    const [hosted, external] = postItems(ctx, [
      buildPost({ hosted: true, slug: "a", url: undefined, source: undefined, date: "2026-01-05" }),
      buildPost({ source: "Medium" }),
    ]);
    expect((hosted?.compact as { card: { eye: string } } | undefined)?.card.eye).toBe(
      "Jan 2026 · Posted here",
    );
    expect(hosted?.text).toBe("A post professional software ");
    expect(hosted?.year).toBe(2026);
    expect(
      (external?.compact as { card: { eye: string; external: boolean } } | undefined)?.card,
    ).toMatchObject({
      eye: "Jan 2024 · Medium",
      external: true,
    });
    expect(postItems(ctx)).toHaveLength(content.posts.length);
  });
});
