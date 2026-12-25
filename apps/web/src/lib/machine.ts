// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The files written for machines rather than people: the blog's RSS, Atom and JSON feeds,
 * the sitemap, robots.txt, llms.txt and security.txt. Every address in them is absolute, and held
 * marks become plain words.
 *
 * @module
 */

import { PREVIEW_BUILD, SITE_URL, absolute } from "./config";
import { content, postsByDate, type Post } from "./content";
import { unmark } from "./held";
import { PRIVATE_PATHS, QUIET_PATHS, sentCsp } from "./layout";
import { esc, plain, slug } from "./html";
import { publicPaths, routes } from "./routes";

/** A post's own address: its page here, or the original. An archived post has none. */
const permalink = (p: Post): string | undefined => (p.hosted ? absolute(`blog/${p.slug}/`) : p.url);

/** Where a post's entry links: its own address, or the blog for an archived post. */
const link = (p: Post): string => permalink(p) ?? absolute("blog/");

/**
 * A post's id in the feeds: its own address, or for an archived post a tag URI (RFC 4151) made from
 * its date and title, so two archived posts never share the blog's address as their id.
 */
const idOf = (p: Post): string =>
  permalink(p) ?? `tag:${new URL(SITE_URL).hostname},${p.date}:${slug(p.title)}`;

/** A post's summary as plain text, if it has one. */
const summary = (p: Post): string | undefined =>
  p.summary === undefined ? undefined : unmark(plain(p.summary));

/** A post's section and sub-section, as the feeds' category. */
const category = (p: Post): string => `${p.section}/${p.sub}`;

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
    .map((p) => {
      const text = summary(p);
      return `<item><title>${esc(unmark(plain(p.title)))}</title><link>${esc(link(p))}</link><guid isPermaLink="${permalink(p) ? "true" : "false"}">${esc(idOf(p))}</guid><pubDate>${stamp(p.date).toUTCString()}</pubDate><category>${esc(category(p))}</category>${
        text === undefined ? "" : `<description>${esc(text)}</description>`
      }</item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(name)}</title><link>${esc(absolute("blog/"))}</link><description>Posts by ${esc(name)}</description><language>en</language><atom:link href="${esc(absolute("blog/feed.xml"))}" rel="self" type="application/rss+xml"/>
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
    .map((p) => {
      const text = summary(p);
      return `<entry><title>${esc(unmark(plain(p.title)))}</title><id>${esc(idOf(p))}</id><link href="${esc(link(p))}"/><updated>${stamp(p.date).toISOString()}</updated><category term="${esc(category(p))}"/>${
        text === undefined ? "" : `<summary>${esc(text)}</summary>`
      }</entry>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>${esc(name)}</title><id>${esc(absolute("blog/"))}</id><link href="${esc(absolute("blog/"))}"/><link rel="self" href="${esc(absolute("blog/atom.xml"))}"/><author><name>${esc(name)}</name></author><updated>${updated}</updated>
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
        const item: Record<string, unknown> = { id: idOf(p), url: link(p) };
        if (!p.hosted && p.url) item["external_url"] = p.url;
        item["title"] = unmark(plain(p.title));
        const text = summary(p);
        if (text !== undefined) item["summary"] = text;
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
 * Every indexable page, for search engines. A preview build (dev.markurtz.com, a pull
 * request's or a local one) lists none, so its pages stay out of search.
 */
export const sitemap = (
  preview: boolean = PREVIEW_BUILD,
): string => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${(preview ? [] : publicPaths()).map((p) => `  <url><loc>${esc(absolute(p))}</loc></url>`).join("\n")}
</urlset>
`;

/**
 * robots.txt: everything may be crawled, and the sitemap is named. The embeds are not disallowed:
 * they carry noindex, and a crawler kept out would never read it. A preview build disallows all.
 */
export const robots = (preview: boolean = PREVIEW_BUILD): string => `User-agent: *
${preview ? "Disallow: /" : "Allow: /"}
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
  // Section pages, each album, and each Lab project and recipe; no photo's or film's own page.
  const top = publicPaths().filter(
    (p) =>
      p.split("/").filter(Boolean).length <= 2 ||
      p.startsWith("lab/") ||
      /^studio\/albums\/[^/]+\/$/.test(p),
  );
  return `# ${name}

> ${description}

## Pages

${top.map(line).join("\n")}

## Feeds

- [Blog RSS](${absolute("blog/feed.xml")})
- [Blog Atom](${absolute("blog/atom.xml")})
- [Blog JSON Feed](${absolute("blog/feed.json")})
- [Sitemap](${absolute("sitemap.xml")}): every page
`;
};

/**
 * security.txt (RFC 9116): reports go to GitHub's private advisories. It expires a year after the
 * build, so each release and Sunday's redeploy keep it current.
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

/** HSTS for a year, subdomains included (media, dev and the portal), and not yet preloaded. */
export const HSTS = "max-age=31536000; includeSubDomains";

/** The folder the build puts its hash-named files in, and how long a copy of one stays good. */
export const BUNDLED = "_astro";
export const IMMUTABLE = "public, max-age=31536000, immutable";

/** The plain-text files the build writes, by their path from the site's root. */
export const TEXT_FILES = ["robots.txt", "llms.txt", ".well-known/security.txt"];

/**
 * `_headers`, which Cloudflare reads when it serves the site's files: HSTS, the content security
 * policy (the one the page's meta tag carries: the public one, the strict one for the client
 * portal and shared links, and the embeds' own, each with who may frame the page), the rest of
 * the site's response headers, a year's caching for the hash-named files, and UTF-8 for the text
 * files.
 * A preview build is never indexed, nor is any workers.dev address. The client portal sends no
 * referrer at all. Responses the client Worker makes set their own headers.
 */
export const headers = (preview: boolean = PREVIEW_BUILD): string =>
  [
    "/*",
    `  Strict-Transport-Security: ${HSTS}`,
    `  Content-Security-Policy: ${sentCsp("public")}`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    ...(preview ? ["  X-Robots-Tag: noindex"] : []),
    "",
    // Every file in _astro/ (bundles, images, the icon sprite) is named by a hash of its content,
    // so a copy is good for good.
    `/${BUNDLED}/*`,
    `  Cache-Control: ${IMMUTABLE}`,
    "",
    // Cloudflare serves a .txt file as text/plain with no charset, so a browser may misread its
    // accents; these say UTF-8.
    ...TEXT_FILES.flatMap((file) => [
      `/${file}`,
      "  ! Content-Type",
      "  Content-Type: text/plain; charset=utf-8",
      "",
    ]),
    // The client portal and shared links have no search, so they keep the strict policy, and a
    // private link's token never leaves in a referrer. Cloudflare gives a path the headers of every
    // rule that matches it, in file order, and joins two values of one header with a comma: two
    // policies, both enforced. So each of these rules comes after "/*" and first detaches the
    // public ones.
    ...[
      ...PRIVATE_PATHS.map((path) => [path, "private"] as const),
      // The page a dead link opens keeps the search, but counts no visits and sends no referrer.
      ...QUIET_PATHS.map((path) => [path, "quiet"] as const),
    ].flatMap(([path, kind]) => [
      `/${path}*`,
      "  ! Content-Security-Policy",
      `  Content-Security-Policy: ${sentCsp(kind)}`,
      "  ! Referrer-Policy",
      "  Referrer-Policy: no-referrer",
      "",
    ]),
    // Any site may frame an embed. An embed's meta policy narrows this one; an address here with
    // no embed gets the 404 page, which keeps the public policy it needs.
    "/embed/*",
    "  ! Content-Security-Policy",
    `  Content-Security-Policy: ${sentCsp("embed")}`,
    "",
    "https://:sub.workers.dev/*",
    "  X-Robots-Tag: noindex",
    "",
  ].join("\n");

/**
 * Addresses with no page of their own, each sent on to the page that lists what is under it.
 * Only parents of real pages belong here; a renamed item's old addresses come from its record.
 */
export const REDIRECTS: readonly (readonly [from: string, to: string])[] = [
  ["/studio/albums/", "/studio/"],
  ["/studio/places/", "/studio/map/"],
  ["/lab/", "/lab/projects/"],
];

/**
 * Each renamed item's earlier addresses, from its media record's `names` (a rename keeps them):
 * the old page, with or without its last slash, and everything under it go to the new one.
 */
export const renamed = (): readonly (readonly [from: string, to: string])[] =>
  [...content.records].flatMap(([path, r]) =>
    (r.names ?? []).flatMap(
      (old) =>
        [
          [`/${old}`, `/${path}/`],
          [`/${old}/*`, `/${path}/:splat`],
        ] as const,
    ),
  );

/**
 * `_redirects`, which Cloudflare reads when it serves the site's files: each one permanent. A rule
 * matches its address exactly, and Cloudflare adds a last slash only where a page is, so each
 * address with no page is written both ways.
 */
export const redirects = (): string =>
  [
    ...REDIRECTS.flatMap(([from, to]) => [
      [from.replace(/\/$/, ""), to] as const,
      [from, to] as const,
    ]),
    ...renamed(),
  ]
    .map(([from, to]) => `${from} ${to} 301`)
    .join("\n") + "\n";
