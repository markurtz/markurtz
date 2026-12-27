// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Page documents as the pages read them: albums in their place by date, projects and hosted posts
// with their keys under the names the pages use.
import { describe, expect, test } from "vitest";
import { content } from "../../../../src/lib/content";
import { albumRecords, hostedPost, projectRecords } from "../../../../src/lib/content/pages";
import { albumEntry, buildHostedEntry, buildProjectPage } from "../../../helpers/builders";

describe("albumRecords", { tags: ["sanity"] }, () => {
  test("the albums list newest first by the day each began, as Studio has always listed them", () => {
    expect(content.studio.map((a) => a.slug)).toEqual([
      "burning-man-2026",
      "eclipse-cruise-2026",
      "jordan-2026",
      "egypt-2026",
      "mediterranean-2025",
      "vegas-utah-2025",
      "jetblue-25-for-25",
      "iceland-2025",
      "brazil-2025",
      "antarctica",
      "argentina-2024",
      "france-2024",
      "cancun-tulum-2024",
      "nordics-2023",
      "italy-2023",
      "slovenia-2023",
      "hawaii-2022",
      "cancun-2018",
      "kennebec-rafting",
    ]);
    expect(content.studio.map((a) => a.order)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });

  test("one day breaks no tie: two albums that began together list by name", () => {
    const list = albumRecords([
      albumEntry("b", { date: "2024-01-01" }),
      albumEntry("a", { date: "2024-01" }),
      albumEntry("c", { date: "2025" }),
    ]);
    expect(list.map((a) => [a.id, a.data.order])).toEqual([
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
  });

  test("an album's keys become the names its pages read, its dates written from date and until", () => {
    const [a] = albumRecords([
      albumEntry("w", {
        date: "2024-12-23",
        until: "2025-01-03",
        priority: 2,
        area: "Chile",
        lenses: "A lens",
        manyTrips: true,
        yt: "aaaaaaaaaaa",
        top: { layout: "side", covers: [3, 1] },
      }),
    ]);
    expect(a?.data).toEqual({
      order: 1,
      slug: "w",
      priority: 2,
      region: "Polar",
      title: "An album",
      place: "A place",
      area: "Chile",
      year: 2024,
      shown: "2024–25",
      dates: "Dec 23, 2024–Jan 3, 2025",
      camera: "A camera",
      lenses: "A lens",
      editor: "An editor",
      manyTrips: true,
      moment: "A moment.",
      story: "A story.",
      kinds: ["photo"],
      yt: "aaaaaaaaaaa",
      covers: [3, 1],
    });
    const [plain] = albumRecords([
      albumEntry("p", { intro: undefined, until: undefined, when: "Weekends, all year" }),
    ]);
    expect(plain?.data).not.toHaveProperty("story");
    expect(plain?.data).not.toHaveProperty("shown");
    expect(plain?.data.dates).toBe("Weekends, all year");
  });
});

describe("projectRecords", { tags: ["sanity"] }, () => {
  test("a project's summary is its line, its date its year, its intro its words", () => {
    expect(
      projectRecords([
        {
          id: "stool",
          data: buildProjectPage({
            date: "2019-06",
            yt: "aaaaaaaaaaa",
            priority: 3,
            design: { plans: "soon" },
            code: {},
            top: { layout: "side", covers: [2] },
          }),
        },
      ])[0]?.data,
    ).toEqual({
      order: 1,
      title: "A thing",
      desc: "A thing.",
      year: 2019,
      yt: "aaaaaaaaaaa",
      type: "woodworking",
      tags: [],
      priority: 3,
      gear: [],
      build: {},
      design: { plans: "soon" },
      code: {},
      slug: "stool",
      body: "Built.",
      covers: [2],
    });
    const [bare] = projectRecords([{ id: "bare", data: buildProjectPage({ intro: undefined }) }]);
    expect(bare?.data.slug).toBe("bare");
    expect(bare?.data).not.toHaveProperty("body");
  });
});

describe("hostedPost", { tags: ["sanity"] }, () => {
  test("a post's summary is listed with it, and its optional keys stay out until set", () => {
    const { data } = buildHostedEntry("2026-02-a-post", {
      summary: "Short.",
      img: "site/avatar",
      read: 3,
      pin: true,
      list: "notes",
      "first ran": "Medium",
    });
    expect(hostedPost(data)).toEqual({
      title: "A post",
      date: "2026-02-01",
      section: "professional",
      sub: "software",
      summary: "Short.",
      img: "site/avatar",
      read: 3,
      pin: true,
      list: "notes",
      firstRan: { source: "Medium", date: "2026-02-01" },
    });
    expect(
      hostedPost(
        buildHostedEntry("2026-02-a-post", { "first ran": "[Medium](https://m.test/a)" }).data,
      ).firstRan,
    ).toEqual({ source: "Medium", date: "2026-02-01", url: "https://m.test/a" });
    // The link becomes the page's canonical address: anything but a web address stops the build.
    for (const bad of ["javascript:alert(1)", "mailto:me@x.test", "/blog/a/", "https://"])
      expect(() =>
        hostedPost(
          buildHostedEntry("2026-02-a-post", { "first ran": `[Medium](${bad})` }).data,
          "a-post",
        ),
      ).toThrow(`blog/posts/a-post is not valid:\n  - first ran: "${bad}" isn't a web address`);
    expect(Object.keys(hostedPost(buildHostedEntry().data))).toEqual([
      "title",
      "date",
      "section",
      "sub",
    ]);
  });
});
