// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page shell around every page's body, ported from the mock's `layout()`: the header with its
 * menu and the footer (N-133). The head lives in `Base.astro`.
 *
 * @module
 */

import { absolute } from "../config";
import { content } from "../content";
import { icon, type PageContext } from "../html";

/** External link marker: an arrow plus words for screen readers. */
export const ext = `<span class="ext" aria-hidden="true">${icon("arrow-up-right")}</span><span class="vh"> (opens another site)</span>`;

/** The monogram and name, linking home. */
export const lockup = (ctx: PageContext): string =>
  `<a class="lockup" href="${ctx.href("")}"><img class="mk" src="${ctx.asset("media/art/mark/mark.svg")}" width="34" height="34" alt=""><span class="lockup-name" aria-label="Mark Kurtz">mar<span class="lockup-k">k</span>urtz</span></a>`;

const themeButton = `<button class="icon-btn theme-btn" type="button" data-theme-toggle aria-label="Theme: System">${icon("monitor")}${icon("sun")}${icon("moon")}</button>`;

/** The header: muted links, the current section in ink with a teal line on the bar's bottom edge. */
export const header = (ctx: PageContext, current: string): string => {
  const links = content.site.menu
    .map(
      ({ label, path }) =>
        `<li><a href="${ctx.href(path)}"${path === current ? ' aria-current="page"' : ""}>${label}</a></li>`,
    )
    .join("");
  return `<header class="site-head">
  <div class="frame head-in">
    ${lockup(ctx)}
    <nav class="primary" aria-label="Primary"><ul class="nav-links" role="list">${links}</ul></nav>
    ${themeButton}
    <button class="icon-btn menu-btn" type="button" popovertarget="menu" aria-label="Open menu">${icon("menu")}</button>
    <div class="menu" id="menu" popover aria-label="Menu">
      <div class="menu-top">${lockup(ctx)}<button class="icon-btn" type="button" popovertarget="menu" popovertargetaction="hide" aria-label="Close menu">${icon("x")}</button></div>
      <ul role="list">${links}</ul>
    </div>
  </div>
</header>`;
};

/** The footer: the links not in the header and every profile. */
export const footer = (ctx: PageContext): string => {
  const links = content.site.more.filter(({ label }) => label !== "RSS feed");
  const socials: [string, string, string, string][] = [
    ...content.site.profiles.map(({ name, url, icon: ic }): [string, string, string, string] => [
      name,
      url,
      ic,
      ' rel="me noopener"',
    ]),
    ["RSS feed", ctx.href("blog/feed.xml"), "rss", ""],
  ];
  return `<footer class="site-foot">
  <div class="frame foot-in">
    <div class="foot-right">
      <nav aria-label="Footer"><ul class="foot-links" role="list">${links.map(({ label, path }) => `<li><a href="${ctx.href(path)}">${label}</a></li>`).join("")}</ul></nav>
      <ul class="soc" role="list">${socials.map(([l, url, ic, rel]) => `<li><a class="icon-btn" href="${url}"${rel} title="${l}">${icon(ic, l)}</a></li>`).join("")}</ul>
    </div>
    <div class="foot-base">${lockup(ctx)}<p><a href="${ctx.href("colophon/#licences")}">Code Apache-2.0 · Photos CC BY-NC · Writing and brand © Mark Kurtz</a> · <a href="https://github.com/markurtz/markurtz" rel="noopener">Code on GitHub</a></p></div>
  </div>
</footer>`;
};

/** The schema.org Person on the home page. */
export const personLd = (): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "Person",
  name: content.site.name,
  url: absolute(),
  jobTitle: "Member of Technical Staff",
  worksFor: { "@type": "Organization", name: "Red Hat" },
  sameAs: content.site.profiles.map((p) => p.url),
});

/** The share banner for a page: PNG, because link previews don't read SVG. */
export const banner = (path: string): string =>
  ["professional", "workshop", "studio", "blog"].find((s) => path.startsWith(`${s}/`)) ?? "default";
