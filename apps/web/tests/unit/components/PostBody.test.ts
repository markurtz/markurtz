// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A post's words laid out as written: the words before the first heading, each section under its
// heading, a media block as a figure of the post's own photos with its line under them, and notes
// set aside.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { withSampleRecord } from "../../helpers/page-sample";

describe("PostBody", { tags: ["sanity"] }, () => {
  test("words, a section heading and a figure of the post's photos", async () => {
    withSampleRecord("blog/posts/sample-post");
    const body = await mountSample("PostBody.astro");
    expect([...body.children].map((e) => e.tagName.toLowerCase())).toEqual([
      "p",
      "p",
      "h2",
      "figure",
      "p",
      // The record's other pictures, which nothing in the body names.
      "figure",
    ]);
    expect(body.querySelector("p em")?.textContent).toBe("opening");
    expect(body.querySelector("p img")).toBeNull();
    expect(body.querySelector("h2")?.id).toBe("a-part");
    const fig = body.querySelector("figure.post-fig") as HTMLElement;
    expect(fig.querySelectorAll("img:not(.pic-blur)")).toHaveLength(2);
    expect(fig.querySelector("figcaption")?.textContent).toBe("Kayaks");
  });

  test("a photo's words for screen readers are its record's, else its name", async () => {
    withSampleRecord("blog/posts/sample-post");
    const body = await mountSample("PostBody.astro");
    const fig = body.querySelector("figure.post-fig") as HTMLElement;
    const alts = [...fig.querySelectorAll("img:not(.pic-blur)")].map((img) =>
      img.getAttribute("alt"),
    );
    expect(alts).toHaveLength(2);
    for (const alt of alts) expect(alt).toBeTruthy();
  });

  test("a section's title is a heading as written: Markdown in it changes nothing", async () => {
    const body = await mountSample("PostBody.astro", {
      layout: {
        flow: "written",
        sections: [{ id: "s", title: "# 1. Loud *and* [clear](x)", text: "Its words." }],
        blocks: [],
      },
    });
    const h2 = body.querySelector("h2") as HTMLElement;
    expect(h2.textContent?.trim()).toBe("# 1. Loud *and* [clear](x)");
    expect(h2.children).toHaveLength(0);
    expect(h2.id).toBe("1-loud-and-clearx");
    expect(body.querySelector("h1")).toBeNull();
  });

  test("pictures nothing names follow the words, less the ones the top shows", async () => {
    withSampleRecord("blog/posts/sample-post");
    const layout = {
      flow: "written",
      sections: [],
      blocks: [{ id: "m", type: "media", items: [3], caption: "One" }],
    };
    const all = await mountSample("PostBody.astro", { layout });
    const figures = [...all.querySelectorAll("figure.post-fig")];
    expect(figures).toHaveLength(2);
    expect(figures[0]?.querySelector("figcaption")?.textContent).toBe("One");
    expect(figures[1]?.querySelector("figcaption")).toBeNull();
    const shown = figures[1]?.querySelectorAll("img:not(.pic-blur), video").length as number;
    expect(shown).toBeGreaterThan(1);
    // The top's pictures are not shown again, and a page that hides the rest shows none of them.
    const less = await mountSample("PostBody.astro", { layout, top: [1] });
    expect(
      less.querySelectorAll("figure.post-fig")[1]?.querySelectorAll("img:not(.pic-blur), video"),
    ).toHaveLength(shown - 1);
    const hidden = await mountSample("PostBody.astro", { layout: { ...layout, rest: "hidden" } });
    expect(hidden.querySelectorAll("figure.post-fig")).toHaveLength(1);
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
