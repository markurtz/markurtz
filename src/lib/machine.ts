// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The files written for machines rather than people (N-152): the blog's RSS, Atom and JSON feeds,
 * the sitemap, robots.txt, llms.txt and security.txt. Every address in them is absolute, and held
 * marks become plain words.
 *
 * @module
 */

import { PREVIEW_BUILD, absolute } from "./config";
import { content, postsByDate, type Post } from "./content";
import { unmark } from "./held";
import { esc, plain } from "./html";
import { publicPaths, routes } from "./routes";

/** A post's public address: its page here, or the original. */
const link = (p: Post): string =>
  p.hosted ? absolute(`blog/${p.slug}/`) : (p.url ?? absolute("blog/"));

/** Midnight UTC on a post's date. */
const stamp = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The site's name and description, without marks. */
const site = (): { name: string; description: string } => ({
  name: content.site.name,
  description: unmark(content.site.description),
});

/** The blog as RSS 2.0. */
export const rss = (): string => {
  const { name } = site();
  const items = postsByDate
    .map(
      (p) =>
        `<item><title>${esc(unmark(plain(p.title)))}</title><link>${esc(link(p))}</link><guid isPermaLink="true">${esc(link(p))}</guid><pubDate>${stamp(p.date).toUTCString()}</pubDate><category>${p.section}/${p.sub}</category>${
          p.source ? `<source url="${esc(link(p))}">${esc(p.source)}</source>` : ""
        }</item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(name)}</title><link>${absolute("blog/")}</link><description>Posts by ${esc(name)}</description><language>en</language><atom:link href="${absolute("blog/feed.xml")}" rel="self" type="application/rss+xml"/>
${items}
</channel></rss>
`;
};

/** The blog as Atom 1.0. */
export const atom = (): string => {
  const { name } = site();
  const posts = postsByDate;
  const updated = posts[0] ? stamp(posts[0].date).toISOString() : new Date(0).toISOString();
  const entries = posts
    .map(
      (p) =>
        `<entry><title>${esc(unmark(plain(p.title)))}</title><id>${esc(link(p))}</id><link href="${esc(link(p))}"/><updated>${stamp(p.date).toISOString()}</updated><category term="${p.section}/${p.sub}"/></entry>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>${esc(name)}</title><id>${absolute("blog/")}</id><link href="${absolute("blog/")}"/><link rel="self" href="${absolute("blog/atom.xml")}"/><author><name>${esc(name)}</name></author><updated>${updated}</updated>
${entries}
</feed>
`;
};

/** The blog as JSON Feed 1.1. */
export const jsonFeed = (): string => {
  const { name, description } = site();
  return `${JSON.stringify(
    {
      version: "https://jsonfeed.org/version/1.1",
      title: name,
      description,
      home_page_url: absolute("blog/"),
      feed_url: absolute("blog/feed.json"),
      language: "en",
      authors: [{ name, url: absolute() }],
      items: postsByDate.map((p) => {
        const item: Record<string, unknown> = { id: link(p), url: link(p) };
        if (!p.hosted && p.url) item["external_url"] = link(p);
        item["title"] = unmark(plain(p.title));
        item["date_published"] = stamp(p.date).toISOString();
        item["tags"] = [p.section, p.sub];
        return item;
      }),
    },
    null,
    2,
  )}\n`;
};

/**
 * Every indexable page, for search engines. A preview build (/dev/ or a pull request's folder)
 * lists none, so its pages stay out of search (launch plan N-022).
 */
export const sitemap = (
  preview: boolean = PREVIEW_BUILD,
): string => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${(preview ? [] : publicPaths()).map((p) => `  <url><loc>${absolute(p)}</loc></url>`).join("\n")}
</urlset>
`;

/** robots.txt: everything may be crawled except the embeds, and the sitemap is named. */
export const robots = (): string => `User-agent: *
Disallow: ${new URL(absolute("embed/")).pathname}
Sitemap: ${absolute("sitemap.xml")}
`;

/** llms.txt (llmstxt.org): the site in a paragraph, then every page with its description. */
export const llms = (): string => {
  const { name, description } = site();
  // Every public path is a route's, so each has its row.
  const byPath = new Map(routes.map((r) => [r.path, r]));
  const line = (path: string): string => {
    const page = byPath.get(path) as (typeof routes)[number];
    const title = page.home ? "Home" : unmark(plain(page.title));
    return `- [${title}](${absolute(path)})${page.description ? `: ${unmark(page.description)}` : ""}`;
  };
  const top = publicPaths().filter((p) => p.split("/").filter(Boolean).length <= 2);
  return `# ${name}

> ${description}

## Pages

${top.map(line).join("\n")}

## Feeds

- [Blog RSS](${absolute("blog/feed.xml")})
- [Blog JSON Feed](${absolute("blog/feed.json")})
- [Sitemap](${absolute("sitemap.xml")}): every page
`;
};

/**
 * security.txt (RFC 9116): reports go to GitHub's private advisories. It expires a year after the
 * build, so the daily rebuild keeps it current.
 */
export const securityTxt = (now = new Date()): string => {
  const expires = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  expires.setUTCHours(0, 0, 0, 0);
  return `Contact: https://github.com/markurtz/markurtz/security/advisories/new
Expires: ${expires.toISOString()}
Preferred-Languages: en
Canonical: ${absolute(".well-known/security.txt")}
Policy: https://github.com/markurtz/markurtz/blob/main/.github/SECURITY.md
`;
};
