// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A post's words laid out as written: the words before the first heading, each section under its
// heading, a media block as a figure of the post's own photos with its line under them, a picture
// kept beside the post drawn as the site's Markdown draws it, and notes set aside.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { withSampleRecord } from "../../helpers/page-sample";

describe("PostBody", { tags: ["sanity"] }, () => {
  test("words, a kept picture, a section heading and a figure of the post's photos", async () => {
    withSampleRecord("blog/posts/sample-post");
    const body = await mountSample("PostBody.astro");
    expect([...body.children].map((e) => e.tagName.toLowerCase())).toEqual([
      "p",
      "p",
      "h2",
      "figure",
      "p",
    ]);
    expect(body.querySelector("p em")?.textContent).toBe("opening");
    const kept = body.querySelector("p img") as HTMLImageElement;
    expect(kept.alt).toBe("A chart");
    expect(kept.getAttribute("src")).toMatch(/pytorch-vs-tensorflow/);
    expect(body.querySelector("h2")?.id).toBe("a-part");
    const fig = body.querySelector("figure.post-fig") as HTMLElement;
    expect(fig.querySelectorAll("img:not(.pic-blur)")).toHaveLength(2);
    expect(fig.querySelector("figcaption")?.textContent).toBe("Kayaks");
  });

  test("a film in a media block plays in the figure, beside the photos", async () => {
    withSampleRecord("blog/posts/sample-post");
    const body = await mountSample("PostBody.astro", {
      layout: {
        flow: "written",
        sections: [],
        blocks: [{ id: "m", type: "media", items: [4, 5], caption: "The water" }],
      },
    });
    const fig = body.querySelector("figure.post-fig") as HTMLElement;
    expect(fig.querySelectorAll("img:not(.pic-blur)")).toHaveLength(1);
    expect(fig.querySelector("video")?.getAttribute("aria-label")).toBe("A film of the kayaks");
  });

  test("a media block with none of its photos shown draws nothing; a note stands aside", async () => {
    const body = await mountSample("PostBody.astro", {
      layout: {
        flow: "written",
        sections: [{ id: "s", text: "Its words." }],
        blocks: [
          { id: "m", type: "media", items: [9, "x"] },
          { id: "n", type: "note", text: "Aside.", at: { start: "s" } },
          { id: "p", type: "place", places: "page", at: { end: "s" } },
        ],
      },
    });
    expect(body.querySelector("figure")).toBeNull();
    expect(body.querySelector("h2")).toBeNull();
    expect(body.querySelector("aside.post-note")?.textContent?.trim()).toBe("Aside.");
    expect(body.textContent).toContain("Its words.");
  });
});
