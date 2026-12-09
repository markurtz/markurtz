// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * About and the footer pages (Uses, Privacy, Colophon), and the two centred pages (404 and link
 * expired), ported from the mock's build.
 *
 * @module
 */

import { btn, kickLine, pageHeader, section } from "../components/page-header";
import { content } from "../content";
import { esc, icon, slug, type PageContext } from "../html";
import type { Page } from "./shared";

/** About. */
export const about = (ctx: PageContext): Page => ({
  title: "About",
  current: "about/",
  description: "About Mark Kurtz, and how to get in touch.",
  body: `${pageHeader(ctx, {
    kicker: "Engineer · Woodworker · Photographer",
    title: "Hi, I'm Mark.",
    lede: "By day I help AI run on less. The rest of the time I'm building furniture or chasing light somewhere far from home.",
    art: "about",
  })}
<section class="section section--flush" aria-label="Bio">
  <div class="frame about-grid">
    <figure class="about-portrait">${ctx.img("avatar", { alt: "Mark Kurtz", sizes: "(min-width: 900px) 360px, 100vw" })}</figure>
    <div class="prose">
      <p>[confirm: how I got into making AI efficient, in a sentence or two]. That question has been my job ever since.</p>
      <p>It took me from Burst and Aisle411 to six years at Neural Magic, where I grew from engineering manager to CTO, and on to Red Hat when it acquired Neural Magic in January 2025. Today I build open-source tools in the vLLM project: LLM Compressor, GuideLLM and Speculators.</p>
      <p>The same itch shows up off the clock. I build furniture, design and print parts, and plan trips around the photos I want to take, from Antarctica to Burning Man.</p>
    </div>
  </div>
</section>
${section({
  id: "find-h",
  title: "Find me elsewhere",
  cls: "section--tint",
  body: `<ul class="profiles" role="list">${content.site.profiles
    .map(
      ({ name, handle, url, icon: ic }) =>
        `<li class="card profile"><span class="profile-icon">${icon(ic)}</span><span><a class="stretch" href="${url}" rel="me noopener">${name}</a><small>${esc(handle)}</small></span>${icon("arrow-up-right")}</li>`,
    )
    .join("")}</ul>`,
})}`,
});

/** My kit: five groups of icon cards. */
export const uses = (ctx: PageContext): Page => ({
  title: "My kit",
  description: "What I reach for at the desk, in the shop and on the road.",
  body: `${pageHeader(ctx, { kicker: "Creator · Tools · Gear", title: "My kit", lede: "What I reach for at the desk, in the shop and on the road.", meta: `Updated ${content.uses.updated}`, art: "home" })}
${content.uses.groups
  .map(({ name, items }, i) =>
    section({
      id: `uses-${slug(name)}`,
      title: name,
      cls: i % 2 ? "section--tint" : "",
      body: `<ul class="profiles uses-grid" role="list">${items
        .map(
          (it) =>
            `<li class="card profile uses-item"><span class="profile-icon">${icon(it.icon)}</span><span><b>${esc(it.name)}</b><small>${esc(it.model)}</small><small class="uses-why">${esc(it.why)}</small></span></li>`,
        )
        .join("")}</ul>`,
    }),
  )
  .join("\n")}`,
});

/** Privacy: what the site collects, why, and for how long. */
export const privacy = (ctx: PageContext): Page => ({
  title: "Privacy",
  description: "What this site collects, why, and how long it keeps it.",
  body: `${pageHeader(ctx, { kicker: "Engineer · Logs · Counts", title: "Privacy", lede: "What this site collects, why, and how long it keeps it.", art: "home" })}
<section class="section section--flush"><div class="frame">
<div class="table-wrap card privacy-table"><table><thead><tr><th scope="col">What</th><th scope="col">Why</th><th scope="col">How long</th></tr></thead><tbody>
<tr><td>Server logs, kept by GitHub Pages</td><td>Keep the site running</td><td>[confirm: 14 days]</td></tr>
<tr><td>Page counts</td><td>See what people read</td><td>Anonymous, [confirm: tool, or none]</td></tr>
</tbody></table></div>
<div class="prose">
<h2>Who else sees a visit</h2>
<ul>
<li><b>GitHub Pages</b> hosts the site, so it sees each page request: your IP address and browser.</li>
<li><b>YouTube</b> serves the thumbnail on every video card, so it sees the same when a page with a video loads. The player loads from YouTube's privacy-enhanced domain, and only after you press play.</li>
<li><b>Cloudflare R2</b> will serve the photos and films once they are uploaded, and sees the same when one loads.</li>
</ul>
</div>
<p class="note-line">The fonts are served from this site, not from a font service.</p>
</div></section>`,
});

/** The public site report form on GitHub. */
const ISSUE_FORM = "https://github.com/markurtz/markurtz/issues/new?template=bug_report.yml";

/** A plain bulleted list of escaped lines. */
const list = (items: readonly string[]): string =>
  `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;

/** Accessibility: the target, how the site is tested, its known limits and how to report a barrier. */
export const accessibility = (ctx: PageContext): Page => {
  const a = content.accessibility;
  return {
    title: "Accessibility",
    description: a.lede,
    body: `${pageHeader(ctx, { kicker: "Engineer · Access · Care", title: "Accessibility", lede: esc(a.lede), meta: `Last reviewed ${esc(a.reviewed)}`, art: "home" })}
<section class="section section--flush"><div class="frame prose">
<h2 id="target">The target</h2>
<p>${esc(a.target)}</p>
<h2 id="testing">How the site is tested</h2>
${list(a.testing)}
<h2 id="limitations">Known limitations</h2>
${list(a.limitations)}
<h2 id="report">Report a barrier</h2>
<p>${esc(a.report)}</p>
<div class="actions">${btn(ISSUE_FORM, esc(a.issue), "primary")}</div>
</div></section>`,
  };
};

/** Colophon: type, color, build, and the licences for the code, writing and photos. */
export const colophon = (ctx: PageContext): Page => {
  return {
    title: "Colophon",
    description: "Built by hand, like the furniture: the type, colors and build behind this site.",
    body: `${pageHeader(ctx, { kicker: "Engineer · Type · Build", title: "Colophon", lede: "Built by hand, like the furniture.", art: "home" })}
<section class="section section--flush"><div class="frame">
<h2 class="h3 colo-h">Type and color</h2>
<div class="colo-type">
  <div class="card colo-face"><p class="colo-sample colo-sample--display">Aa</p><p><b>Inter Display</b><small>Headings</small></p></div>
  <div class="card colo-face"><p class="colo-sample colo-sample--body">Aa</p><p><b>Source Serif 4</b><small>Reading</small></p></div>
  <div class="card colo-face"><p class="colo-sample colo-sample--mono">Aa</p><p><b>Geist Mono</b><small>Dates and code</small></p></div>
</div>
<ul class="colo-swatches" role="list">${[
      ["Teal", "#489D99"],
      ["Teal text", "#33716E"],
      ["Navy", "#121B30"],
      ["Page", "#F8FAFC"],
      ["Dark page", "#0B1220"],
    ]
      .map(
        ([n, hex]) =>
          `<li class="card"><span class="colo-chip" style="background:${hex}"></span><b>${n}</b><code>${hex}</code></li>`,
      )
      .join("")}</ul>
<h2 class="h3 colo-h">Build</h2>
<dl class="facts colo-build"><div><dt>Generator</dt><dd>Astro</dd></div><div><dt>Hosting</dt><dd>GitHub Pages</dd></div><div><dt>Photos</dt><dd>Cloudflare R2</dd></div><div><dt>Source</dt><dd><a href="https://github.com/markurtz/markurtz" rel="noopener">github.com/markurtz/markurtz</a></dd></div></dl>
<div class="prose">
<h2 id="licences">Licences</h2>
<p>The code behind this site is open source under the <a href="https://github.com/markurtz/markurtz/blob/main/LICENSE" rel="noopener">Apache License 2.0</a>, and so are the code snippets in posts.</p>
<p>My public photos and films are licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/" rel="noopener">CC BY-NC 4.0</a>, so you can use them for non-commercial work with credit. Until they are uploaded, each one shows a placeholder.</p>
<p>My writing, art and brand, including my name and logo, are all rights reserved (<a href="https://github.com/markurtz/markurtz/blob/main/LICENSES/LicenseRef-AllRightsReserved.txt" rel="noopener">notice</a>).</p>
<p>Video thumbnails load from YouTube and belong to each video's owner.</p>
<p>To use something another way, ask through the <a href="https://github.com/markurtz/markurtz/issues/new?template=bug_report.yml" rel="noopener">site report form</a> and choose "Request permission".</p>
</div></div></section>`,
  };
};

/** The page Pages serves for an unknown address. */
export const notFound = (ctx: PageContext): Page => ({
  title: "Page not found",
  noindex: true,
  body: `<section class="center-page">
  <div class="frame stack-s">
    <img class="edge-art" src="${ctx.asset("media/art/edge/404.svg")}" width="960" height="440" alt="">
    ${kickLine("Engineer · Missing · Moved")}
    <h1 class="h1">This page isn't here</h1>
    <p class="lede">The address may be mistyped, or the page has moved. Try one of these, or search the blog.</p>
    <form class="search-box search-box--lg" role="search" action="${ctx.href("blog/")}" method="get"><label class="vh" for="q404">Search posts</label>${icon("search")}<input id="q404" name="q" type="search" placeholder="Search posts"></form>
    <div class="actions">${btn(ctx.href(""), "Home", "primary")}${btn(ctx.href("professional/"), "Professional")}${btn(ctx.href("workshop/"), "Workshop")}${btn(ctx.href("studio/"), "Studio")}</div>
  </div>
</section>`,
});

/** The page a turned-off share link lands on. */
export const linkExpired = (ctx: PageContext): Page => ({
  title: "Gone, but not lost",
  noindex: true,
  body: `<section class="center-page">
  <div class="frame stack-s">
    <img class="edge-art" src="${ctx.asset("media/art/edge/link-expired.svg")}" width="960" height="440" alt="">
    ${kickLine("Engineer · Expired · Revoked")}
    <h1 class="h1">Gone, but not lost</h1>
    <p class="lede">This link was turned off. Ask whoever sent it for a new one.</p>
    <div class="actions">${btn(ctx.href("studio/"), "See Studio", "primary")}</div>
  </div>
</section>`,
});
