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
<tr><td>Server logs</td><td>Keep the site running</td><td>[confirm: 14 days]</td></tr>
<tr><td>Page counts</td><td>See what people read</td><td>Anonymous, [confirm: tool, or none]</td></tr>
<tr><td>Contact messages</td><td>Reply to you</td><td>In my email only</td></tr>
<tr><td>Client access log</td><td>Check and revoke access</td><td>[confirm: 90 days]</td></tr>
</tbody></table></div>
<p class="note-line">Videos load from YouTube's privacy-enhanced domain, and only after you press play.</p>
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
<div class="actions">${btn("#contact", esc(a.contact), "primary")}${btn(ISSUE_FORM, esc(a.issue))}</div>
</div></section>`,
  };
};

/** The credited artist of a stand-in photo, by key. */
const artistOf = (key: string): string =>
  content.media.images.find((m) => m.key === key)?.credit?.artist ?? key;

/** Colophon: type, color, build, and the credits for every stand-in photo and film. */
export const colophon = (ctx: PageContext): Page => {
  const credited = content.media.images
    .filter((m) => m.standin && m.credit)
    .toSorted((a, b) => a.key.localeCompare(b.key));
  const films = content.studio.flatMap((s) => {
    const film = s.film;
    const media = film && content.media.films.find((f) => f.key === film.key);
    return film && media?.standin ? [{ work: s, dur: film.dur, from: media.from ?? [] }] : [];
  });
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
<dl class="facts colo-build"><div><dt>Generator</dt><dd>Astro</dd></div><div><dt>Hosting</dt><dd>GitHub Pages</dd></div><div><dt>Photos</dt><dd>Cloudflare R2</dd></div><div><dt>Source</dt><dd><a href="https://github.com/markurtz/markurtz" rel="noopener">github.com/markurtz/markurtz</a> [confirm: public]</dd></div></dl>
<div class="prose">
<h2 id="photos">Photos and films</h2>
<p>The code behind this site is open source under the <a href="https://github.com/markurtz/markurtz/blob/main/LICENSE" rel="noopener">Apache License 2.0</a>. My writing, art and brand are all rights reserved, and stand-ins keep their own licenses.</p>
<p>All photos and films are mine. Public photos are shared under CC BY-NC, so you can use them for non-commercial work with credit. Ask if you'd like to use one another way.</p>
<h2 id="credits">Stand-in credits</h2>
<p>Until launch, the photos on this site are stand-ins used under their licenses. Talk and video thumbnails are from my own YouTube recordings.</p>
</div>
<div class="table-wrap card credits"><table><thead><tr><th scope="col">Photo</th><th scope="col">By</th><th scope="col">License</th></tr></thead><tbody>${credited
      .map(({ credit }) =>
        credit
          ? `<tr><td><a href="${credit.source}" rel="noopener">${esc(credit.title)}</a></td><td>${esc(credit.artist)}</td><td>${esc(credit.license)}</td></tr>`
          : "",
      )
      .join("")}</tbody></table></div>
<div class="prose colophon-films">
<h2 id="films">Stand-in films</h2>
<p>The films in Studio are stand-ins, not my footage. Each is a short clip made by slowly panning across the stand-in photos credited above, so the cards, the cinema band and the viewer have something to play. My own films will replace them, along with a short muted preview for each card.</p>
</div>
<div class="table-wrap card credits"><table><thead><tr><th scope="col">Film</th><th scope="col">Made from</th><th scope="col">Length</th></tr></thead><tbody>${films
      .map(
        ({ work, dur, from }) =>
          `<tr><td><a href="${ctx.href(`studio/${work.slug}/`)}">${esc(work.title)}</a> (stand-in)</td><td>${[...new Set(from.map(artistOf))].map(esc).join(", ")}</td><td>${dur}</td></tr>`,
      )
      .join("")}</tbody></table></div></div></section>`,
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
    <p class="lede">This link was turned off. Ask whoever sent it, or write to me and I'll sort it out.</p>
    <div class="actions">${btn("#contact", "Contact Mark", "primary")}${btn(ctx.href("studio/"), "See Studio")}</div>
  </div>
</section>`,
});
