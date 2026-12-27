// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// What each card shows, for every kind of record, including the records the site has none of yet
// (a talk with no recording, a hosted post): those are added to the real content for the test.
import { describe, expect, test } from "vitest";
import {
  cap,
  citation,
  coverKey,
  eventLabel,
  fill,
  plural,
  researchLink,
  downloadLine,
  repoUrl,
  sectionName,
  stLine,
  stPlace,
  talkWhen,
  venueOf,
  firstLine,
  postLinkText,
  postUrl,
  startYear,
  talkKind,
  talkLines,
  projectField,
  profileOf,
  homePicks,
  type HomeKind,
} from "../../../src/lib/cards";
import { ownPicture } from "../../../src/lib/card-art";
import { content as data, type Project, type Talk } from "../../../src/lib/content";
import { pageContext } from "../../../src/lib/html";
import {
  albumEntry,
  buildHostedEntry,
  buildPost,
  buildPostEntry,
  buildTalk,
  buildWork,
  filmRecord,
  projectEntry,
} from "../../helpers/builders";
import { withRecords } from "../../helpers/content";
import { siteConfig } from "../../../src/site.config";

const ctx = pageContext("");

/** A photo the site has, for a post's picture: the build refuses a key no record holds. */
const PHOTO = data.media.images[0]?.key as string;

describe("fill", { tags: ["sanity"] }, () => {
  test("fills each {name}, and leaves one with no value as it is", () => {
    expect(fill("studio.photoOf", { title: "Ice", n: 2 })).toBe("Ice, photo 2 of {total}");
  });
});

describe("plural", { tags: ["sanity"] }, () => {
  test("one thing takes no ending, and none or several take an s", () => {
    expect([0, 1, 2].map(plural)).toEqual(["s", "", "s"]);
  });
});

describe("cap, talkKind and startYear", { tags: ["sanity"] }, () => {
  test.each([
    [["keynote"], "Keynote"],
    [[], "Talk"],
  ])("a talk tagged %j is a %s", (tags, kind) => {
    expect(talkKind({ tags })).toBe(kind);
  });

  test("the first letter goes up, and a role starts in its date's year", () => {
    expect(cap("builds")).toBe("Builds");
    expect(startYear({ date: "2019" })).toBe(2019);
  });
});

describe("names and dates", { tags: ["sanity"] }, () => {
  test("sections and event links have their words", () => {
    expect(sectionName("studio")).toBe("Studio");
    expect([eventLabel({}), eventLabel({ eventKind: "episode" })]).toEqual([
      "Event page",
      "Episode page",
    ]);
  });

  test.each([
    [{ date: "2025" }, "2025"],
    [{ date: "2025-10" }, "Oct 2025"],
    [{ date: "2025-10-16" }, "Oct 2025"],
  ])("a talk dated %j is %s", (k, when) => {
    expect(talkWhen(k)).toBe(when);
  });
});

describe("repoUrl, researchLink, venueOf and citation", { tags: ["sanity"] }, () => {
  test("a repo is on GitHub unless it has its own page", () => {
    expect(repoUrl({ repo: "o/n" })).toBe("https://github.com/o/n");
    expect(repoUrl({ repo: "o/n", url: "https://x.test/" })).toBe("https://x.test/");
  });

  test("a paper's card goes to its PDF on the media host, else its first link off-site", () => {
    expect(researchLink({})).toBeUndefined();
    expect(researchLink({ links: { PDF: 3, arXiv: "https://arxiv.org/x" } })).toEqual({
      href: "https://arxiv.org/x",
      external: true,
    });
    expect(
      researchLink({ pdf: "https://m.test/a/01/v/a.pdf", links: { arXiv: "https://arxiv.org/x" } }),
    ).toEqual({ href: "https://m.test/a/01/v/a.pdf", external: false });
  });

  test("a download's line: its type, a PDF's pages and its size", () => {
    const d = { href: "h", kind: "pdf" as const, bytes: 1_500_000 };
    // With no type and no pages the line is the size alone.
    const sizes = [800, 84_000, 2_449_000, 12_600_000, 10, 3.2e9, 4.5e12];
    expect(
      sizes.map((bytes) => downloadLine({ ...d, kind: "file", name: "README", bytes })),
    ).toEqual(["0.8 KB", "84 KB", "2.4 MB", "13 MB", "0.1 KB", "3.2 GB", "4500 GB"]);
    expect(downloadLine({ ...d, name: "a.pdf", pages: 12 })).toBe("PDF · 12 pages · 1.5 MB");
    expect(downloadLine({ ...d, name: "a.pdf", pages: 1 })).toBe("PDF · 1 page · 1.5 MB");
    expect(downloadLine({ ...d, kind: "file", name: "README" })).toBe("1.5 MB");
  });

  test("a granted patent shows no venue; other entries show theirs", () => {
    expect(venueOf({ kind: "Patent", venue: "Granted patent" })).toBe("");
    expect(venueOf({ kind: "Patent", venue: "Patent application" })).toBe("Patent application");
    expect(venueOf({ kind: "Paper", venue: "ICML 2020" })).toBe("ICML 2020");
  });

  test("a citation is plain, with held facts left out", () => {
    const held = ["[", "confirm the year]"].join("");
    expect(
      citation({
        authors: "**M. Kurtz**, A. B",
        title: `**Sparse** ${held} ⟦nets⟧`,
        venue: "⟦ICML⟧",
        date: "2020",
      } as Parameters<typeof citation>[0]),
    ).toBe("M. Kurtz, A. B. Sparse nets. ICML, 2020.");
  });
});

describe("Studio and Lab lines", { tags: ["sanity"] }, () => {
  test("a work's short place is its area, and its year is the shown one", () => {
    const s = buildWork({ area: "Area", shown: "2024–25" });
    expect([stPlace(s), stPlace(s, false), stLine(s), stLine(buildWork())]).toEqual([
      "Area",
      "A place",
      "Area · 2024–25",
      "A place · 2024",
    ]);
  });
});

describe("projectField", { tags: ["sanity"] }, () => {
  test("an empty or missing field reads as nothing", () => {
    const w = { title: "A", year: 2020, desc: "" } as unknown as Project;
    expect([
      projectField(w, "title"),
      projectField(w, "year"),
      projectField(w, "desc"),
      projectField(w, "files"),
    ]).toEqual(["A", "2020", "", ""]);
  });
});

describe("firstLine", { tags: ["sanity"] }, () => {
  test.each([
    ["One. Two.", "One."],
    ["Only one.", "Only one."],
    ["No stop", "No stop."],
    ["Hello! More.", "Hello!"],
    ["Why? Because.", "Why?"],
    ["Wait…", "Wait…"],
    ["v1.2 shipped. Then more.", "v1.2 shipped."],
    ["", ""],
    ["  ", ""],
  ])("%j → %j", (text, line) => {
    expect(firstLine(text)).toBe(line);
  });
});

describe("posts' links", { tags: ["sanity"] }, () => {
  test.each([
    [
      "a hosted post is its page here",
      buildPost({ hosted: true, slug: "a-post", url: undefined }),
      "blog/a-post/",
    ],
    ["an external post is its original", buildPost(), "https://example.com/post"],
    [
      "an archived post with no copy is the blog",
      buildPost({ url: undefined, archived: true }),
      "blog/",
    ],
  ])("%s", (_name, post, href) => {
    expect(postUrl(ctx, post)).toBe(href);
  });

  test.each([
    ["a known host", buildPost({ url: "https://medium.com/x" }), "Read on Medium"],
    [
      "an unknown host names the source",
      buildPost({ url: "https://x.test/", source: "X" }),
      "Read on X",
    ],
    [
      "an archived copy",
      buildPost({ url: "https://web.archive.org/web/1/x" }),
      "Read the archived copy",
    ],
    ["no link and no source", buildPost({ url: undefined, source: undefined }), "Read on "],
  ])("%s", (_name, post, text) => {
    expect(postLinkText(post).replace(/\s+$/, " ")).toBe(text);
  });
});

describe("coverKey", { tags: ["sanity"] }, () => {
  test("a work's cover is its first photo, else its film's poster, else coming soon", () => {
    const film = { key: "studio/w/film", dur: "1:00" };
    expect(coverKey(buildWork({ photos: ["a", "b"], film }))).toBe("a");
    expect(coverKey(buildWork({ photos: [], film }))).toBe("studio/w/film-poster");
    expect(coverKey(buildWork({ photos: [] }))).toBe("site/coming-soon");
  });
});

describe("homeCard", { tags: ["sanity"] }, () => {
  test("cards for records with no recording, no citations, no photo, a film, a photo and a hosted page", async () => {
    const cards = await withRecords(
      {
        talks: [
          buildTalk({
            id: "no-video",
            yt: undefined,
            event: "https://example.test/event",
          }),
        ],
        research: [
          {
            id: "no-cites",
            kind: "Paper",
            title: "**A** paper",
            authors: "**M. Kurtz**",
            venue: "",
            year: 2020,
            tags: [],
            org: "red-hat",
          },
        ],
        projects: [
          projectEntry("no-photo", {
            title: "No photo",
            type: "electronics",
            build: { status: "Soon" },
          }),
        ],
        media: [filmRecord("filmed")],
        studio: [
          albumEntry("filmed"),
          albumEntry("on-youtube", { yt: "aaaaaaaaaaa" }),
          albumEntry("empty"),
        ],
        hosted: [
          buildHostedEntry("2026-01-hosted", {
            title: "Hosted",
            date: "2026-01-02",
            img: PHOTO,
          }),
        ],
      },
      () => import("../../../src/lib/cards"),
    );
    const card = (kind: Parameters<typeof cards.homeCard>[1], key: string, i = 0) =>
      cards.homeCard(ctx, kind, key, i);
    expect(card("talk", "no-video", 4)).toMatchObject({
      media: { cover: "talk-mic" },
      play: false,
    });
    expect(card("paper", "no-cites")).toMatchObject({
      eye: "",
      title: "A paper",
      tag: { text: "Paper" },
    });
    expect(card("project", "no-photo", 1)).toMatchObject({
      media: { cover: "el-breadboard" },
      tag: { text: "Soon" },
      eye: "2020",
    });
    expect(card("studio", "filmed").tag).toEqual({ text: "Film", lead: "play" });
    expect(card("studio", "filmed").media).toEqual({ img: "studio/albums/filmed/01-poster" });
    expect(card("studio", "on-youtube").media).toEqual({ img: "yt-aaaaaaaaaaa" });
    // An album with nothing posted yet draws one of the album set.
    expect(card("studio", "empty").media).toEqual({ cover: expect.stringMatching(/^alb-/) });
    expect(card("post", "hosted")).toMatchObject({
      href: "blog/hosted/",
      external: false,
      media: { img: PHOTO },
      tag: undefined,
    });
  });

  test("cards for the site's own records of every kind", async () => {
    const cards = await import("../../../src/lib/cards");
    const { content } = await import("../../../src/lib/content");
    const repo = content.software[0];
    const talk = content.talks.find((k) => k.yt);
    const paper = content.research.find((p) => p.kind === "Paper" && p.cites);
    const project = content.projects.find(
      (w) => ownPicture(w.img) && !w.badge && w.sub === w.views[0],
    );
    const work = content.studio.find((s) => !s.film);
    const post = content.posts.find((p) => !p.hosted && !p.img && p.source && !p.list);
    const card = (kind: Parameters<typeof cards.homeCard>[1], key = "") =>
      cards.homeCard(ctx, kind, key, 0);
    expect(card("software", repo?.id).tag).toEqual({ text: repo?.lang });
    expect(card("talk", talk?.id)).toMatchObject({ media: { img: `yt-${talk?.yt}` }, play: true });
    expect(card("paper", paper?.id).eye).toMatch(/ · \d+ citations$/);
    expect(card("project", project?.slug)).toMatchObject({
      media: { img: project?.img },
      tag: undefined,
    });
    expect(card("studio", work?.slug).tag).toBeUndefined();
    expect(card("post", post?.title)).toMatchObject({
      media: { cover: "post-text" },
      tag: { text: post?.source },
    });
    const built = cards.builtCards(ctx, [
      `/professional/software/${repo?.id ?? ""}`,
      `/professional/speaking/${talk?.id ?? ""}`,
    ]);
    expect(built.map((c) => c.iconName)).toEqual(["code", "mic"]);
  });
});

describe("stripPosts and builtCards", { tags: ["sanity"] }, () => {
  test("a sub-section's posts come first, then the section's, then the newest elsewhere: three in all", async () => {
    const cards = await import("../../../src/lib/cards");
    const { content } = await import("../../../src/lib/content");
    const lab = content.posts.find((p) => p.section === "lab");
    const keys = cards.stripPosts("lab", "recipes");
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBe(lab && (lab.slug ?? lab.title));
    expect(cards.stripPosts("lab")).toEqual(keys);
    expect(cards.stripPosts("professional", "research").length).toBe(3);
  });

  test("a role with no highlights has no cards, and a paper with no venue shows its kind", async () => {
    const cards = await withRecords(
      {
        research: [
          {
            id: "no-venue",
            kind: "Patent",
            title: "A patent",
            authors: "M. Kurtz",
            venue: "",
            year: 2020,
            tags: [],
            org: "red-hat",
            order: 9002,
          },
        ],
      },
      () => import("../../../src/lib/cards"),
    );
    expect(cards.builtCards(ctx)).toEqual([]);
    expect(cards.builtCards(ctx, ["/professional/research/no-venue"])[0]?.eye).toBe("Patent");
  });
});

describe("profileOf", { tags: ["sanity"] }, () => {
  test("finds a profile by its service's name, and stops the build for one not listed", () => {
    expect(profileOf("GitHub").url).toBe(siteConfig.profiles.find((p) => p.name === "GitHub")?.url);
    expect(() => profileOf("Nowhere")).toThrow("No Nowhere profile in src/site.config.ts");
  });
});

/** A talk with this id. */
const talkNamed = (id: string, more: Partial<Talk>) => buildTalk({ id, ...more });

describe("Home's picks", { tags: ["sanity"] }, () => {
  test("a record's level is its priority, or 3 when pinned on a list with none, else 1", async () => {
    const cards = await withRecords(
      {
        talks: [
          talkNamed("one", { priority: 1 }),
          talkNamed("none", {}),
          talkNamed("one-too", { priority: 1 }),
          talkNamed("two-pinned", { priority: 2, pin: true }),
          talkNamed("three-pinned", { priority: 3, pin: true }),
          talkNamed("pinned", { pin: true }),
          talkNamed("three", { priority: 3 }),
        ].map((k, i) => Object.assign(k, { date: `2024-0${9 - i}` })),
      },
      () => import("../../../src/lib/cards"),
    );
    // Those on one level keep the list's order, so each sits between two of its own.
    const names = ["one", "none", "one-too", "two-pinned", "three", "pinned", "three-pinned"];
    expect(cards.homePicks("talk", names)).toEqual([
      "three-pinned",
      "pinned",
      "three",
      "two-pinned",
      "one",
      "none",
      "one-too",
    ]);
  });

  test("Home's project row leads with the projects at level 3", () => {
    const top = data.projects.filter((p) => p.sub === p.views[0] && p.priority === 3);
    expect(top.length).toBeGreaterThan(0);
    expect(homePicks("project").slice(0, top.length)).toEqual(top.map((p) => p.slug));
  });

  test("each row takes the highest level first, newest first within it, then the next level down", () => {
    const rows = {
      software: [data.software, (r: { id: string }) => r.id],
      talk: [data.talks, (r: { id: string }) => r.id],
      paper: [data.research, (r: { id: string }) => r.id],
      project: [data.projects.filter((p) => p.sub === p.views[0]), (r: { slug: string }) => r.slug],
      studio: [data.studio, (r: { slug: string }) => r.slug],
      post: [data.posts, (r: { slug?: string; title: string }) => r.slug ?? r.title],
    } as const;
    type Ranked = { readonly priority?: 1 | 2 | 3; readonly pin?: boolean };
    const level = (r: Ranked): number => r.priority ?? (r.pin ? 3 : 1);
    for (const [kind, [list, key]] of Object.entries(rows)) {
      const picks = homePicks(kind as HomeKind);
      expect(picks).toHaveLength(3);
      const records = picks.map((k) =>
        (list as readonly Ranked[]).find((r) => (key as (r: unknown) => string)(r) === k),
      ) as Ranked[];
      const levels = records.map(level);
      // Never a lower level before a higher one, and nothing left out ranks above the last pick.
      expect(levels).toEqual(levels.toSorted((a, b) => b - a));
      const left = (list as readonly Ranked[]).filter((r) => !records.includes(r));
      expect(Math.max(...left.map(level))).toBeLessThanOrEqual(levels.at(-1) as number);
      // Within a level, in the list's own order: newest first.
      const at = records.map((r) => (list as readonly unknown[]).indexOf(r));
      const sameLevelOutOfOrder = at.filter(
        (n, i) => i > 0 && levels[i] === levels[i - 1] && n < (at[i - 1] as number),
      );
      expect(sameLevelOutOfOrder).toEqual([]);
    }
    expect(homePicks("talk")).toEqual([
      "what-survives-compression",
      "genai-at-scale",
      "cerebras-ai-day",
    ]);
    expect(homePicks("talk", undefined, 1)).toEqual(["what-survives-compression"]);
    expect(homePicks("talk", ["genai-at-scale"])).toEqual(["genai-at-scale"]);
    // Picks show in the row's sort, whatever order Home's file names them in.
    const two = homePicks("talk", undefined, 2);
    expect(homePicks("talk", two.toReversed())).toEqual(two);
    // A post hosted here is picked by its slug.
    const hosted = "2022-state-of-competitive-ml-the-downfall-of-tensorflow";
    expect(homePicks("post", [hosted])).toEqual([hosted]);
    expect(() => homePicks("talk", ["no-such-talk"])).toThrow(
      "Home picks no talk named no-such-talk",
    );
    expect(() => homePicks("talk", ["x"], 3, "src/content/page.yaml")).toThrow(
      "src/content/page.yaml picks no talk named x",
    );
  });
});

describe("a post's drawing", { tags: ["sanity"] }, () => {
  test("each list takes its own three drawings in turn by the card's place", async () => {
    const cards = await withRecords(
      {
        posts: [
          buildPostEntry("a-post", { title: "A post" }),
          buildPostEntry("an-explainer", { title: "An explainer", list: "explainers" }),
          buildPostEntry("a-note", { title: "A note", list: "notes" }),
        ],
      },
      () => import("../../../src/lib/cards"),
    );
    const cover = (title: string, i: number) => cards.homeCard(ctx, "post", title, i).media.cover;
    expect([0, 1, 2, 3].map((i) => cover("A post", i))).toEqual([
      "post-text",
      "post-code",
      "post-photo",
      "post-text",
    ]);
    expect(cover("An explainer", 1)).toBe("xp-book");
    expect(cover("A note", 3)).toBe("nt-check");
  });
});

describe("talkLines", { tags: ["sanity"] }, () => {
  test("a venue splits into where it was and who I gave it with", () => {
    expect(talkLines("Red Hat AI Day of Learning · with Megan Flynn")).toEqual({
      where: "Red Hat AI Day of Learning",
      who: "With Megan Flynn",
    });
    expect(talkLines("TechEx · I moderated · Panel")).toEqual({
      where: "TechEx · Panel",
      who: "I moderated",
    });
    expect(talkLines("ICML 2020")).toEqual({ where: "ICML 2020" });
  });
});
