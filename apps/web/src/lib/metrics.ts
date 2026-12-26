// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The numbers the site counts or fetches: GitHub stars across my repositories and Google Scholar
 * citations, fetched once per build when FETCH_METRICS is 1 (the deploy sets it, so the weekly
 * deploy refreshes them). Any other build, and any build whose fetch fails, uses the last numbers
 * stored in `siteConfig.metrics`. Counts of papers, patents and talks come from the stored items.
 * Google Scholar refuses GitHub's runners (403), so a deploy usually keeps the stored citation
 * count and says so in a warning on the run; update `citations` in src/site.config.ts by hand.
 *
 * @module
 */

import { content, type Paper, type Repo } from "./content";
import { env } from "./env";
import { siteConfig } from "../site.config";

/** How long one fetch may take before the stored numbers are used instead. */
const TIMEOUT_MS = 15_000;
/** Scholar lists at most this many papers on one profile page. */
const SCHOLAR_PAGE = 100;
/** A Scholar profile row's title link, then its "cited by" link, read within one table row. */
const SCHOLAR_ROW =
  /class="gsc_a_at"[^>]*>([^<]*)<\/a>[\s\S]*?class="gsc_a_ac[^"]*"[^>]*>(\d*)<\/a>/;
/** The profile's total citations: the first number in its "Cited by" table. */
const SCHOLAR_TOTAL = /class="gsc_rsb_std">(\d+)</;

/** A title as Scholar and the site can both match it: lower case, letters and digits only. */
const titleKey = (title: string): string =>
  title
    .replace(/\*\*/g, "")
    // Every HTML code is a mark between words here (an apostrophe, a dash, an ampersand), by its
    // name or its number, so none is left to read as letters and digits of the title.
    .replace(/&(?:#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * A paper's count on Scholar: its exact title, or one title starting with the whole words of the
 * other (a title with or without its subtitle); of several, the one closest in length. A title
 * with no letters or digits matches nothing, since every title starts with the empty one.
 */
const scholarCites = (byTitle: ReadonlyMap<string, number>, title: string): number | undefined => {
  const k = titleKey(title);
  if (!k) return undefined;
  const exact = byTitle.get(k);
  if (exact !== undefined) return exact;
  const near = [...byTitle]
    .filter(([s]) => s.startsWith(`${k} `) || k.startsWith(`${s} `))
    .toSorted(([a], [b]) => Math.abs(a.length - k.length) - Math.abs(b.length - k.length));
  return near[0]?.[1];
};

const get = async (url: string, headers: Record<string, string> = {}): Promise<Response> => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
};

/** The repositories whose stars are fetched: public ones, still open, hosted on GitHub. */
const PUBLIC_REPOS = content.software.filter((r) => !r.closed && !r.url);

/**
 * The stars on every public repository listed under Software, by its id. A repository that fails
 * is named in a warning and keeps its stored count; only when every repository fails does the
 * fetch fail as a whole.
 */
const fetchStars = async (): Promise<Map<string, number>> => {
  const token = env("GITHUB_TOKEN");
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const repos = PUBLIC_REPOS;
  const results = await Promise.allSettled(
    repos.map(async (r) => {
      const data = (await (
        await get(`https://api.github.com/repos/${r.repo ?? ""}`, headers)
      ).json()) as {
        stargazers_count?: number;
      };
      return data.stargazers_count ?? 0;
    }),
  );
  const failed = results.flatMap((r, i) =>
    r.status === "rejected" ? [{ repo: repos[i] as (typeof repos)[number], why: r.reason }] : [],
  );
  if (failed.length && failed.length === results.length) throw failed[0]?.why;
  for (const { repo, why } of failed)
    console.warn(`metrics: stars of ${repo.repo ?? ""} not fetched (${String(why)})`);
  return new Map(
    results.flatMap((r, i) => (r.status === "fulfilled" ? [[(repos[i] as Repo).id, r.value]] : [])),
  );
};

/** Total citations and each paper's, by title, from the Scholar profile. */
const fetchScholar = async (): Promise<{ total: number; byTitle: Map<string, number> }> => {
  const profile = siteConfig.profiles.find((p) => p.name === "Google Scholar");
  if (!profile) throw new Error("no Google Scholar profile in site.config.ts");
  const url = new URL(profile.url);
  url.searchParams.set("hl", "en");
  url.searchParams.set("pagesize", String(SCHOLAR_PAGE));
  const html = await (await get(url.href, { "accept-language": "en" })).text();
  const total = SCHOLAR_TOTAL.exec(html)?.[1];
  if (!total) throw new Error("Scholar answered without a citation count (likely a robot check)");
  const byTitle = new Map<string, number>();
  for (const row of html.split(/<tr\b/)) {
    const [, title = "", n] = SCHOLAR_ROW.exec(row) ?? [];
    if (titleKey(title)) byTitle.set(titleKey(title), Number(n || 0));
  }
  return { total: Number(total), byTitle };
};

/** Runs one fetch, or says why it fell back to the stored number. */
const attempt = async <T>(what: string, run: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await run();
  } catch (error) {
    const why = `metrics: ${what} not fetched, using the stored number (${String(error)})`;
    // On GitHub Actions the warning also shows on the run's summary, so a refused fetch is seen.
    console.warn(env("GITHUB_ACTIONS") === "true" ? `::warning title=Stored numbers::${why}` : why);
    return undefined;
  }
};

const fetching = env("FETCH_METRICS") === "1";
const [stars, scholar] = fetching
  ? await Promise.all([
      attempt("GitHub stars", fetchStars),
      attempt("Scholar citations", fetchScholar),
    ])
  : [undefined, undefined];

/** A repository's stars: the fetched count, else the one stored with it. */
export const starsOf = (r: Pick<Repo, "id" | "stars">): number | undefined =>
  stars?.get(r.id) ?? r.stars;

/**
 * GitHub stars across my repositories: the fetched counts added up, a repository whose fetch
 * failed counted by the number stored with it. Since the stored number is a total, a partial sum
 * never goes below it; when nothing was fetched it stands alone.
 */
const fetchedStars = (got: ReadonlyMap<string, number>): number => {
  const sum = PUBLIC_REPOS.reduce((a, r) => a + (got.get(r.id) ?? r.stars ?? 0), 0);
  return got.size < PUBLIC_REPOS.length ? Math.max(sum, siteConfig.metrics.stars) : sum;
};
export const STARS: number = stars ? fetchedStars(stars) : siteConfig.metrics.stars;

/** My citations on Google Scholar. */
export const CITATIONS: number = scholar?.total ?? siteConfig.metrics.citations;

/** A paper's citations: Scholar's count when it was fetched, else the stored one. */
export const citesOf = (p: Paper): number | undefined =>
  p.kind === "Paper" ? ((scholar && scholarCites(scholar.byTitle, p.title)) ?? p.cites) : undefined;

/** A count shortened for a sort band's heading: 9,200 as "9.2k". */
export const compact = (n: number): string =>
  n >= 1000 ? `${(Math.round(n / 100) / 10).toString()}k` : String(n);

/**
 * A headline count rounded to the nearest 500, so it doesn't go stale between updates: 836 as "1K",
 * 1,240 as "1K", 1,250 as "1.5K". Under 500 it stays exact, since rounding would make it 0.
 */
export const roughly = (n: number): string => {
  if (n < 500) return n.toLocaleString("en-US");
  const k = Math.round(n / 500) / 2;
  return `${k.toLocaleString("en-US")}K`;
};

/** How many papers and patents are stored. */
export const PAPERS: number = content.research.filter((p) => p.kind !== "Patent").length;
export const PATENTS: number = content.research.filter((p) => p.kind === "Patent").length;

/** A profile's handle with `{papers}` and `{citations}` filled in. */
export const filledHandle = (handle: string): string =>
  handle
    .replace("{papers}", PAPERS.toLocaleString("en-US"))
    .replace("{citations}", roughly(CITATIONS));

/** The stats row on Home: each number, the big ones to the nearest 500 (roughly), and its label's key. */
export const homeStats = (): readonly {
  value: string;
  label: "stats.stars" | "stats.papers" | "stats.patents" | "stats.talks";
  n?: string;
}[] => [
  { value: roughly(STARS), label: "stats.stars" },
  { value: String(PAPERS), label: "stats.papers", n: roughly(CITATIONS) },
  { value: String(PATENTS), label: "stats.patents" },
  { value: String(content.talks.length), label: "stats.talks" },
];
