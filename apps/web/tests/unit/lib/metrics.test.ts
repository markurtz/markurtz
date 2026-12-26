// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The counted and fetched numbers: with no fetch (tests never set FETCH_METRICS), the stored ones.
import { http, HttpResponse } from "msw";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { content } from "../../../src/lib/content";
import {
  CITATIONS,
  PAPERS,
  PATENTS,
  STARS,
  citesOf,
  compact,
  filledHandle,
  homeStats,
  roughly,
} from "../../../src/lib/metrics";
import { siteConfig } from "../../../src/site.config";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { server } from "../../helpers/setup";

describe("metrics", { tags: ["smoke"] }, () => {
  test("without a fetch, stars and citations are the stored numbers", () => {
    expect(STARS).toBe(siteConfig.metrics.stars);
    expect(CITATIONS).toBe(siteConfig.metrics.citations);
  });

  test("the stored numbers say the day they were fetched", () => {
    const { asOf } = siteConfig.metrics;
    expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(asOf)).toBeLessThanOrEqual(Date.now());
  });

  test("papers, patents and talks are counted from the stored items", () => {
    // A report counts as a paper, as it does on a role's card.
    expect(PAPERS).toBe(
      content.research.filter((p) => p.kind === "Paper" || p.kind === "Report").length,
    );
    expect(PAPERS + PATENTS).toBe(content.research.length);
    expect(PATENTS).toBe(content.research.filter((p) => p.kind === "Patent").length);
    expect(homeStats().map((s) => s.value)).toEqual([
      roughly(STARS),
      String(PAPERS),
      String(PATENTS),
      String(content.talks.length),
    ]);
  });

  test("only papers carry citations", () => {
    for (const p of content.research)
      expect(citesOf(p) === undefined).toBe(p.kind !== "Paper" || p.cites === undefined);
  });

  test("big counts are shortened and handles are filled", () => {
    expect(compact(950)).toBe("950");
    expect(compact(12_495)).toBe("12.5k");
    expect(filledHandle("{papers} papers · {citations} citations")).toBe(
      `${PAPERS} papers · ${roughly(CITATIONS)} citations`,
    );
  });

  test("headline citations round to the nearest 500, and small counts stay exact", () => {
    expect(roughly(65)).toBe("65");
    expect(roughly(499)).toBe("499");
    expect(roughly(836)).toBe("1K");
    expect(roughly(1_240)).toBe("1K");
    expect(roughly(1_250)).toBe("1.5K");
    expect(roughly(12_495)).toBe("12.5K");
    expect(roughly(12_760)).toBe("13K");
    expect(homeStats()[1]?.n).toBe(roughly(CITATIONS));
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

describe("fetching the numbers (FETCH_METRICS=1)", { tags: ["regression"] }, () => {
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
            `<td class="gsc_rsb_std">1234</td>${row(title, "77")}${row("Something else", "")}`,
          ),
        ),
      ],
      { GITHUB_TOKEN: "t" },
    );
    const repos = content.software.filter((r) => !r.closed && !r.url);
    expect(m.STARS).toBe(2 * repos.length);
    expect(auth.every((a) => a === "Bearer t")).toBe(true);
    expect(m.CITATIONS).toBe(1234);
    expect(paper && m.citesOf(paper)).toBe(77);
  });

  test("a title that starts the other matches; no match keeps the stored count", async () => {
    const m = await fresh([
      http.get("https://api.github.com/repos/:owner/:name", () => HttpResponse.json({})),
      http.get(scholarUrl(), () =>
        HttpResponse.text(`<td class="gsc_rsb_std">5</td>${row("**Short** &amp;", "9")}`),
      ),
    ]);
    expect(m.STARS).toBe(0);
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
    expect(m.STARS).toBe(100_000 * (repos.length - 1) + (broken?.stars ?? 0));
    expect(broken?.stars).toBeGreaterThan(0);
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
    expect(m.STARS).toBe(siteConfig.metrics.stars);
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
    expect(m.STARS).toBe(siteConfig.metrics.stars);
    expect(m.CITATIONS).toBe(siteConfig.metrics.citations);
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
    expect(m.CITATIONS).toBe(siteConfig.metrics.citations);
    expect(printed.warn[0]).toMatch(/no Google Scholar profile in site\.config\.ts/);
  });
});
