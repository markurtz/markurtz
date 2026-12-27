// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The counted and fetched numbers: with no fetch (tests never set FETCH_METRICS), the stored ones.
import { http, HttpResponse } from "msw";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { content } from "../../../src/lib/content";
import { citesOf, compact, filledHandle, homeStats } from "../../../src/lib/metrics";
import { siteConfig } from "../../../src/site.config";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { server } from "../../helpers/setup";

type Metrics = Pick<typeof import("../../../src/lib/metrics"), "homeStats" | "filledHandle">;

/** A headline count as Home and a profile write it: the nearest 500 as "1.5K", under 500 exact. */
const headline = (n: number): string =>
  n < 500 ? String(n) : `${(Math.round(n / 500) / 2).toLocaleString("en-US")}K`;
/** Home's star count, and a profile's citations, as a page shows them. */
const starsShown = (m: Metrics): string | undefined => m.homeStats()[0]?.value;
const citationsShown = (m: Metrics): string => m.filledHandle("{citations}");

/** How many research entries are of these kinds. */
const countOf = (...kinds: string[]): number =>
  content.research.filter((p) => kinds.includes(p.kind)).length;

describe("metrics", { tags: ["smoke"] }, () => {
  test("without a fetch, stars and citations are the stored numbers", () => {
    expect(starsShown({ homeStats, filledHandle })).toBe(headline(siteConfig.metrics.stars));
    expect(citationsShown({ homeStats, filledHandle })).toBe(
      headline(siteConfig.metrics.citations),
    );
  });

  test("the stored numbers say the day they were fetched", () => {
    const { asOf } = siteConfig.metrics;
    expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(asOf)).toBeLessThanOrEqual(Date.now());
  });

  test("papers, patents and talks are counted from the stored items", () => {
    // A report counts as a paper, as it does on a role's card.
    const [papers, patents] = [countOf("Paper", "Report"), countOf("Patent")];
    expect(papers + patents).toBe(content.research.length);
    expect(homeStats().map((s) => s.value)).toEqual([
      headline(siteConfig.metrics.stars),
      String(papers),
      String(patents),
      String(content.talks.length),
    ]);
    expect(filledHandle("{papers} papers · {citations} citations")).toBe(
      `${papers} papers · ${headline(siteConfig.metrics.citations)} citations`,
    );
  });

  test("only papers carry citations", () => {
    for (const p of content.research)
      expect(citesOf(p) === undefined).toBe(p.kind !== "Paper" || p.cites === undefined);
  });

  test("a sort band's heading shortens a big count", () => {
    expect(compact(950)).toBe("950");
    expect(compact(12_495)).toBe("12.5k");
  });
});

const scholarUrl = (): string =>
  siteConfig.profiles.find((p) => p.name === "Google Scholar")?.url.split("?")[0] ?? "";

const row = (title: string, n: string): string =>
  `<tr class="gsc_a_tr"><td><a class="gsc_a_at" href="#">${title}</a></td><td><a class="gsc_a_ac gs_ibl">${n}</a></td></tr>`;

/** A Scholar row whose "cited by" cell has no link. */
const rowNoCount = (title: string): string =>
  `<tr class="gsc_a_tr"><td><a class="gsc_a_at" href="#">${title}</a></td><td></td></tr>`;

/** The metrics module, imported fresh with the environment and answers given. */
const fresh = async (
  handlers: Parameters<typeof server.use>,
  vars: Record<string, string | undefined> = {},
): Promise<typeof import("../../../src/lib/metrics")> => {
  withEnv({ FETCH_METRICS: "1", ...vars });
  server.use(...handlers);
  vi.resetModules();
  return import("../../../src/lib/metrics");
};

/** Answers for every repository's stars and for the Scholar profile, whose total is `citations`. */
const answers = (citations: number): Parameters<typeof server.use> => [
  http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
  http.get(scholarUrl(), () =>
    HttpResponse.text(`<td class="gsc_rsb_std">${String(citations)}</td>`),
  ),
];

describe("fetching the numbers (FETCH_METRICS=1)", { tags: ["regression"] }, () => {
  test.each([
    [65, "65"],
    [499, "499"],
    [836, "1K"],
    [1_240, "1K"],
    [1_250, "1.5K"],
    [12_495, "12.5K"],
    [12_760, "13K"],
  ])("%i citations show as %s, on a profile and on Home", async (n, shown) => {
    const m = await fresh(answers(n));
    expect(citationsShown(m)).toBe(shown);
    expect(m.homeStats()[1]?.n).toBe(shown);
  });

  const paper = content.research.find((p) => p.kind === "Paper" && p.title.length > 20);

  test("adds up the stars and reads each paper's citations from Scholar", async () => {
    const auth: (string | null)[] = [];
    const title = (paper?.title ?? "").replaceAll("&", "&amp;");
    const m = await fresh(
      [
        http.get("https://api.github.com/repos/:owner/:name", ({ request }) => {
          auth.push(request.headers.get("authorization"));
          return HttpResponse.json({ stargazers_count: 2 });
        }),
        http.get(scholarUrl(), () =>
          HttpResponse.text(
            `<td class="gsc_rsb_std">432</td>${row(title, "77")}${row("Something else", "")}`,
          ),
        ),
      ],
      { GITHUB_TOKEN: "t" },
    );
    const repos = content.software.filter((r) => !r.closed && !r.url);
    expect(starsShown(m)).toBe(headline(2 * repos.length));
    expect(auth.every((a) => a === "Bearer t")).toBe(true);
    expect(citationsShown(m)).toBe("432");
    expect(paper && m.citesOf(paper)).toBe(77);
  });

  test("a title that starts the other matches; no match keeps the stored count", async () => {
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
      http.get(scholarUrl(), () =>
        HttpResponse.text(`<td class="gsc_rsb_std">5</td>${row("**Short** &amp;", "9")}`),
      ),
    ]);
    expect(starsShown(m)).toBe("0");
    const base = { ...(paper as NonNullable<typeof paper>), cites: 3 };
    expect(m.citesOf({ ...base, title: "Short title, longer" })).toBe(9);
    expect(m.citesOf({ ...base, title: "Nothing alike" })).toBe(3);
  });

  test("one repository that fails is named, and the others' stars still count", async () => {
    const printed = captureConsole();
    const repos = content.software.filter((r) => !r.closed && !r.url);
    const broken = repos.at(0);
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", ({ params }) =>
        `${String(params["owner"])}/${String(params["name"])}` === broken?.repo
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ stargazers_count: 100_000 }),
      ),
      http.get(scholarUrl(), () => HttpResponse.text("<p>Are you a robot?</p>")),
    ]);
    // The total counts the failed one by its stored stars.
    const others = 100_000 * (repos.length - 1);
    expect(starsShown(m)).toBe(headline(others + (broken?.stars ?? 0)));
    // It has enough of them to show in the total.
    expect(starsShown(m)).not.toBe(headline(others));
    // A repository not fetched keeps its stored stars; the others take their fetched ones.
    expect(m.starsOf(broken as (typeof repos)[number])).toBe(broken?.stars);
    expect(m.starsOf(repos.at(1) as (typeof repos)[number])).toBe(100_000);
    expect(printed.warn).toContainEqual(
      expect.stringMatching(new RegExp(`^metrics: stars of ${broken?.repo ?? ""} not fetched`)),
    );
  });

  test("a title's HTML codes, by name or number, are marks between its words", async () => {
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
      http.get(scholarUrl(), () =>
        HttpResponse.text(
          `<td class="gsc_rsb_std">5</td>${row("What&#39;s new &ndash; pruning&#x27;s limits &amp; more", "21")}${row("It&#8217;s sparse", "22")}`,
        ),
      ),
    ]);
    const base = { ...(paper as NonNullable<typeof paper>), cites: 3 };
    expect(m.citesOf({ ...base, title: "What's new – pruning's limits & more" })).toBe(21);
    expect(m.citesOf({ ...base, title: "It’s sparse" })).toBe(22);
  });

  test("a title matches another only at a whole word, and the closest of several", async () => {
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
      http.get(scholarUrl(), () =>
        HttpResponse.text(
          `<td class="gsc_rsb_std">5</td>${row("Sparse", "1")}${row("Sparse models at scale: a long study of everything", "2")}${row("Sparse models at scale", "3")}`,
        ),
      ),
    ]);
    const base = { ...(paper as NonNullable<typeof paper>), cites: 9 };
    // "Sparsely" only starts with the letters of "Sparse": not the same title.
    expect(m.citesOf({ ...base, title: "Sparsely connected" })).toBe(9);
    // A subtitle the site adds: the title nearest in length, not the first that starts it.
    expect(m.citesOf({ ...base, title: "Sparse models at scale: a study" })).toBe(3);
  });

  test("a partial star count never goes below the stored total", async () => {
    captureConsole();
    const broken = content.software.find((r) => !r.closed && !r.url);
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", ({ params }) =>
        `${String(params["owner"])}/${String(params["name"])}` === broken?.repo
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ stargazers_count: 1 }),
      ),
      http.get(scholarUrl(), () => HttpResponse.text("<p>Are you a robot?</p>")),
    ]);
    expect(starsShown(m)).toBe(headline(siteConfig.metrics.stars));
  });

  test("a row's count is read within its own row, and an empty title matches nothing", async () => {
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
      http.get(scholarUrl(), () =>
        HttpResponse.text(
          `<td class="gsc_rsb_std">5</td>${rowNoCount("Lonely paper")}${row("Next paper", "42")}${row("", "7")}${row("...", "8")}`,
        ),
      ),
    ]);
    const base = { ...(paper as NonNullable<typeof paper>), cites: 3 };
    expect(m.citesOf({ ...base, title: "Lonely paper" })).toBe(3);
    expect(m.citesOf({ ...base, title: "Next paper" })).toBe(42);
    expect(m.citesOf({ ...base, title: "**" })).toBe(3);
    expect(m.citesOf({ ...base, title: "Something new" })).toBe(3);
  });

  test("a failed fetch warns and keeps the stored numbers", async () => {
    const printed = captureConsole();
    const m = await fresh(
      [
        http.get(
          "https://api.github.com/repos/:owner/:name",
          () => new HttpResponse(null, { status: 403 }),
        ),
        http.get(scholarUrl(), () => HttpResponse.text("<p>Are you a robot?</p>")),
      ],
      { GITHUB_ACTIONS: undefined },
    );
    expect(starsShown(m)).toBe(headline(siteConfig.metrics.stars));
    expect(citationsShown(m)).toBe(headline(siteConfig.metrics.citations));
    expect(printed.warn).toEqual([
      expect.stringMatching(
        /^metrics: GitHub stars not fetched, using the stored number \(Error: https:\/\/api\.github\.com\/repos\/.*: 403\)$/,
      ),
      expect.stringMatching(/^metrics: Scholar citations not fetched.*robot check/),
    ]);
  });

  test("on GitHub Actions, a refused fetch is a warning on the run", async () => {
    const printed = captureConsole();
    await fresh(
      [
        http.get("https://api.github.com/repos/:owner/:name", () =>
          HttpResponse.json({ stargazers_count: 1 }),
        ),
        http.get(scholarUrl(), () => new HttpResponse(null, { status: 403 })),
      ],
      { GITHUB_ACTIONS: "true" },
    );
    expect(printed.warn).toEqual([
      expect.stringMatching(
        /^::warning title=Stored numbers::metrics: Scholar citations not fetched, using the stored number \(Error: .*: 403\)$/,
      ),
    ]);
  });

  test("with no Scholar profile, citations stay stored", async () => {
    const printed = captureConsole();
    vi.doMock("../../../src/site.config", async (original) => {
      const real = (await original()) as { siteConfig: typeof siteConfig };
      return {
        siteConfig: {
          ...real.siteConfig,
          profiles: real.siteConfig.profiles.filter((p) => p.name !== "Google Scholar"),
        },
      };
    });
    onTestFinished(() => {
      vi.doUnmock("../../../src/site.config");
    });
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () =>
        HttpResponse.json({ stargazers_count: 1 }),
      ),
    ]);
    expect(citationsShown(m)).toBe(headline(siteConfig.metrics.citations));
    expect(printed.warn[0]).toMatch(/no Google Scholar profile in site\.config\.ts/);
  });
});
