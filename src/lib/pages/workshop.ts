// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Workshop, its three lists and one page per project, ported from the mock's build
 * (page-review/workshop/final.md).
 *
 * @module
 */

import { featuredCard, video, wf } from "../components/cards";
import { listTemplate, type Filter } from "../components/list";
import { btn, facts, more, pageHeader, section } from "../components/page-header";
import { ext } from "../components/shell";
import { content, projectBySlug, type Project } from "../content";
import { esc, icon, type PageContext } from "../html";
import { workWith, wsSmall, wsStrip, workshopItems, type Page } from "./shared";

/** Each section: name, intro, the line on its card, and its art. */
export const SUBS: Record<
  string,
  readonly [name: string, intro: string, tile: string, art: string]
> = {
  builds: [
    "Builds",
    "If I can't buy it, I build it.",
    "Built by hand: beds, tables, benches and the odd flaming rig.",
    "builds",
  ],
  designs: [
    "Designs",
    "Plans to make, change and make better.",
    "Drawn to share: the plans behind the builds.",
    "designs",
  ],
  code: [
    "Code",
    "Software for the shop, in the open.",
    "Written for the shop: software for making things.",
    "code",
  ],
};

const SUB_KICK: Record<string, string> = {
  builds: "Creator · Woodworker · Builder",
  designs: "Creator · Designer · Modeler",
  code: "Engineer · Programmer · Toolmaker",
};

const WS_FILTERS: Record<string, Filter[]> = {
  builds: [
    ["tag", "video", "⟦Has video⟧"],
    ["tag", "plans", "⟦Has plans⟧"],
    ["status", "In progress", "In progress"],
  ],
  designs: [
    ["tag", "plans", "Plans"],
    ["tag", "3d printing", "3D models"],
  ],
  code: [],
};

const subName = (key: string): string => SUBS[key]?.[0] ?? key;

const wsCount = (k: string): string => {
  const n = content.workshop.filter((w) => w.sub === k).length;
  return k === "builds"
    ? `${n} builds`
    : k === "designs"
      ? `⟦${n} coming soon⟧`
      : `${n} project${n === 1 ? "" : "s"}`;
};

/** Workshop's landing page. */
export const workshopHub = (ctx: PageContext): Page => ({
  title: "Workshop",
  current: "workshop/",
  description:
    "Furniture, printed parts and the code behind them. Built on weekends, mostly by hand.",
  body: `${pageHeader(ctx, {
    kicker: "Creator · Woodworker · Maker",
    title: "Workshop",
    lede: "Furniture, printed parts and the code behind them. ⟦Built on weekends, mostly by hand.⟧",
    actions: workWith(
      btn(ctx.href("uses/#uses-woodshop"), `${icon("hammer")} See my tools`),
      "Build with me",
    ),
  })}
<section class="section section--flush" aria-label="Sections"><div class="frame"><ul class="sp-grid3 sp-handlist subnav-cards" role="list">${Object.entries(
    SUBS,
  )
    .map(
      ([key, [name, , tile, ic]]) =>
        `<li class="sp-card" data-sc-hand="${key}"><div class="sp-body"><h2 class="sp-t"><span class="sp-ic">${icon(ic)}</span><a class="stretch" href="${ctx.href(`workshop/${key}/`)}">${name}</a><span class="sp-go">${icon("arrow-right")}</span></h2><p class="sp-d">${tile}</p><p class="sp-c">${wsCount(key)}</p></div></li>`,
    )
    .join("")}</ul></div></section>
${section({ id: "feat-h", title: "Featured", body: `<ul class="view" role="list"><li>${featuredCard(ctx, projectBySlug("entertainment-center"), false)}</li></ul>` })}
${section({ id: "wip-h", title: "In progress", body: `<ul class="view sc-grid" role="list">${["furniture-series", "mav-grid", "plans-dining-table", "parametric-bin"].map((s) => `<li>${wsSmall(ctx, projectBySlug(s))}</li>`).join("")}</ul>` })}
${wsStrip(ctx)}`,
});

/** One Workshop section's list. */
export const workshopList =
  (key: string) =>
  (ctx: PageContext): Page => {
    const [name, intro] = SUBS[key] ?? [key, ""];
    return {
      title: name,
      current: "workshop/",
      description: intro,
      body: `${pageHeader(ctx, {
        trail: [
          ["Workshop", "workshop/"],
          [name, ""],
        ],
        kicker: SUB_KICK[key] ?? "",
        title: name,
        lede: intro,
      })}
<section class="section section--list" aria-label="${name} list"><div class="frame">${listTemplate({
        noun: "projects",
        items: workshopItems(
          ctx,
          content.workshop.filter((w) => w.sub === key),
        ),
        filters: WS_FILTERS[key] ?? [],
      })}</div></section>
${wsStrip(ctx)}`,
    };
  };

/** One project's page. */
export const workshopProject =
  (w: Project) =>
  (ctx: PageContext): Page => {
    const media = w.yt
      ? `<div class="detail-video">${video(ctx, w.yt, w.title, { sizes: "(min-width: 1000px) 1100px, 100vw", priority: true })}</div>`
      : w.img
        ? `<figure class="detail-media">${ctx.img(w.img, { alt: w.title, sizes: "(min-width: 1200px) 1150px, 100vw", priority: true })}</figure>`
        : `<figure class="detail-media detail-media--art"><div class="grid-art grid-art--lg" role="img" aria-label="Diagram of MAV Grid modules">${"<span></span>".repeat(20)}</div></figure>`;
    // "The build" only where there is a real log or video; otherwise the lede stands alone.
    const log = [
      w.ext
        ? `<p><a class="btn" href="${w.ext.url}" rel="noopener">${w.ext.label}${ext}</a></p>`
        : "",
      "<p>[confirm: build log steps]</p>",
    ].join("");
    const related = [
      ...content.workshop.filter((o) => o.sub === w.sub && o !== w),
      ...content.workshop.filter((o) => o.sub !== w.sub),
    ].slice(0, 3);
    return {
      title: w.title,
      current: "workshop/",
      description: w.desc,
      image: w.img ?? "",
      body: `<article class="detail">
  ${pageHeader(ctx, {
    trail: [
      ["Workshop", "workshop/"],
      [subName(w.sub), `workshop/${w.sub}/`],
    ],
    kicker: esc(SUB_KICK[w.sub] ?? ""),
    title: esc(wf(w, "title")),
    lede: esc(wf(w, "desc")),
    art: w.sub,
    cls: "ph--detail",
  })}
  <div class="frame">${media}</div>
  <div class="frame detail-grid">
    <div class="prose"><h2>The build</h2>${log}</div>
    <aside class="detail-side" aria-label="Project facts">
      ${facts([
        ["Category", subName(w.sub)],
        ["Year", wf(w, "year")],
        ["Status", w.badge ?? "Finished"],
        ...(w.sub === "designs" ? ([["Files", wf(w, "files")]] as const) : []),
        ["Materials", w.materials ?? "[confirm]"],
        ["Time", w.time ?? "[confirm]"],
        ["Tools", w.tools ?? "[confirm]"],
        ["Dimensions", w.dims ?? "[confirm]"],
        ["Cost", w.cost ?? "[confirm]"],
        ...(w.ask ? ([["Still to confirm", w.ask]] as const) : []),
      ])}
    </aside>
  </div>
</article>
${section({
  id: "more-h",
  title: "More from the workshop",
  cls: "section--tint",
  link: more(ctx.href(`workshop/${w.sub}/`), `See all ${subName(w.sub).toLowerCase()}`),
  body: `<ul class="view sc-grid" role="list">${related.map((o) => `<li>${wsSmall(ctx, o)}</li>`).join("")}</ul>`,
})}`,
    };
  };
