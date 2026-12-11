// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// How pages read content: every lookup finds what exists and fails loudly on what doesn't (content
// map row 17), and a page's words fall back to English.
import { describe, expect, test } from "vitest";
import {
  content,
  imageByKey,
  labels,
  pageCopy,
  paperById,
  postByKey,
  postsByDate,
  projectBySlug,
  repoById,
  talkById,
  workBySlug,
} from "../../../../src/lib/content";
import { buildHostedEntry } from "../../../helpers/builders";

describe("lookups", { tags: ["sanity"] }, () => {
  test.each([
    ["repository", repoById, content.software[0]?.id],
    ["paper", paperById, content.research[0]?.id],
    ["talk", talkById, content.talks[0]?.id],
    ["project", projectBySlug, content.workshop[0]?.slug],
    ["Studio work", workBySlug, content.studio[0]?.slug],
    ["post", postByKey, content.posts[0]?.title],
    ["image", imageByKey, content.media.images[0]?.key],
  ] as const)("a %s is found by its key, and a missing one names it", (what, lookup, key) => {
    expect(lookup(key ?? "")).toBeDefined();
    expect(() => lookup("nowhere")).toThrow(`No ${what} "nowhere" in content`);
  });
});

describe("pageCopy", { tags: ["sanity"] }, () => {
  test("a page's words, English for a language without its own, and a missing page fails", () => {
    expect(pageCopy("about").title).toBeTruthy();
    expect(pageCopy("about", "xx" as never)).toEqual(pageCopy("about"));
    expect(() => pageCopy("nowhere")).toThrow("No page copy: content/pages/en/nowhere.md");
  });
});

describe("hosted posts", { tags: ["sanity"] }, () => {
  test("a hosted post joins the posts and is found by its slug", async () => {
    const { withRecords } = await import("../../../helpers/content");
    const fresh = await withRecords(
      {
        hosted: [buildHostedEntry("2026-02-here", { title: "Here" })],
      },
      () => import("../../../../src/lib/content"),
    );
    expect(fresh.postByKey("here")).toMatchObject({ hosted: true, title: "Here" });
  });
});

describe("labels and postsByDate", { tags: ["sanity"] }, () => {
  test("the labels are content/labels.yaml, and posts run newest first", () => {
    expect(labels.posts.section.length).toBeGreaterThan(0);
    const dates = postsByDate.map((p) => p.date);
    expect(dates).toEqual(dates.toSorted().toReversed());
  });
});
