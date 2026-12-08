// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page shell around every page's body, ported from the mock's `layout()`: the header with its
 * menu, the footer and the contact form in a modal (N-133). The head lives in `Base.astro`.
 *
 * @module
 */

import { API_URL, TURNSTILE_SITE_KEY, absolute } from "../config";
import { content } from "../content";
import { icon, type PageContext } from "../html";

/** External link marker: an arrow plus words for screen readers. */
export const ext = `<span class="ext" aria-hidden="true">${icon("arrow-up-right")}</span><span class="vh"> (opens another site)</span>`;

/** The monogram and name, linking home. */
export const lockup = (ctx: PageContext): string =>
  `<a class="lockup" href="${ctx.href("")}"><img class="mk" src="${ctx.asset("media/art/mark/mark.svg")}" width="34" height="34" alt=""><span class="lockup-name" aria-label="Mark Kurtz">mar<span class="lockup-k">k</span>urtz</span></a>`;

const themeButton = `<button class="icon-btn theme-btn" type="button" data-theme-toggle aria-label="Theme: System">${icon("monitor")}${icon("sun")}${icon("moon")}</button>`;

/**
 * The contact form, in a modal on every page. Every "Get in touch" opens it where you are. Without
 * JavaScript it posts to the API, which answers with a redirect back to the page (N-148).
 */
export const contactDialog = (
  ctx: PageContext,
): string => `<dialog class="contact-dlg" id="contact" aria-labelledby="contact-h">
  <div class="contact-in">
    <div class="contact-head">
      <h2 class="h3" id="contact-h">Say hi</h2>
      <button class="icon-btn" type="button" data-contact-close aria-label="Close">${icon("x")}</button>
    </div>
    <p class="muted">Whether it's a project, a talk or a question about a build, I'd like to hear about it. I reply to every message [confirm: how fast, or drop the timing].</p>
    <form class="form" data-contact novalidate aria-labelledby="contact-h"${API_URL ? ` action="${API_URL}/contact" method="post"` : ""}>
      <input type="hidden" name="return" value="${absolute(ctx.path)}">
      <div class="field"><input id="c-name" name="name" autocomplete="name" placeholder=" " required><label for="c-name">Name</label><p class="field-error" id="c-name-err" hidden></p></div>
      <div class="field"><input id="c-email" name="email" type="email" autocomplete="email" inputmode="email" placeholder=" " required><label for="c-email">Email</label><p class="field-error" id="c-email-err" hidden></p></div>
      <div class="field"><textarea id="c-msg" name="message" rows="5" placeholder=" " required></textarea><label for="c-msg">Message</label><p class="field-error" id="c-msg-err" hidden></p></div>
      <div class="trap" aria-hidden="true"><label for="c-site">Leave this empty</label><input id="c-site" name="website" tabindex="-1" autocomplete="off"></div>
      ${TURNSTILE_SITE_KEY ? `<div class="cf-turnstile" data-sitekey="${TURNSTILE_SITE_KEY}" data-appearance="interaction-only"></div>` : ""}
      <button class="btn btn--primary btn--block" type="submit">Send message ${icon("arrow-right")}</button>
      <p class="form-note" data-form-status role="status">Protected by a privacy-friendly spam check. No tracking.</p>
    </form>
  </div>
</dialog>`;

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

/** The footer: an invitation on the left, the links not in the header and every profile on the right. */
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
    <div class="foot-left">
      <h2 class="foot-h">Want to build something together?</h2>
      <a class="btn btn--primary btn--sm" href="#contact" data-contact-open>Get in touch ${icon("arrow-right")}</a>
    </div>
    <div class="foot-right">
      <nav aria-label="Footer"><ul class="foot-links" role="list">${links.map(({ label, path }) => `<li><a href="${ctx.href(path)}">${label}</a></li>`).join("")}</ul></nav>
      <ul class="soc" role="list">${socials.map(([l, url, ic, rel]) => `<li><a class="icon-btn" href="${url}"${rel} title="${l}">${icon(ic, l)}</a></li>`).join("")}</ul>
    </div>
    <div class="foot-base">${lockup(ctx)}<p>© 2026 Mark Kurtz · <a href="${ctx.href("colophon/#photos")}">Photos CC BY-NC</a> · <a href="https://github.com/markurtz/markurtz" rel="noopener">Code on GitHub</a></p></div>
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
