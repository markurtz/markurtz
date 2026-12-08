// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Home, ported from the mock's build: final content from Mark's round 2 and 3 picks.
 *
 * @module
 */

import { more, section } from "../components/page-header";
import { content } from "../content";
import { icon, type PageContext } from "../html";
import { homeRow, type Page } from "./shared";

/** The posts in Home's last row, by title. */
const HOME_POSTS = [
  "Speculators: Standardized, production-ready speculative decoding",
  "Fly Eagle(3) fly: Faster inference with vLLM & speculative decoding",
  "The hidden cost of large language models",
  "GuideLLM: Evaluate LLM deployments for real-world inference",
];

/** The three doors: name, path, art, line and icon. */
const DOORS = [
  [
    "Professional",
    "professional/",
    "professional",
    "Code and math: understanding how AI works, then building faster models, new techniques and useful software.",
    "professional",
  ],
  [
    "Workshop",
    "workshop/",
    "workshop",
    "Wood, filament and circuits: furniture, printed parts and electronics for around the house.",
    "workshop",
  ],
  [
    "Studio",
    "studio/",
    "studio",
    "Light: photos and films of places and moments, from the Antarctic Peninsula to Black Rock City.",
    "studio",
  ],
] as const;

/** The home page. */
export const home = (ctx: PageContext): Page => ({
  title: content.site.name,
  home: true,
  body: `<section class="home-hero">
  <div class="frame home-hero-in">
    <div class="home-hero-text">
      <p class="kicker kicker--wave">Researcher · Engineer · Creator</p>
      <h1 class="display">Mark Kurtz</h1>
      <p class="lede">Efficient AI at Red Hat. Former CTO of Neural Magic, acquired by Red Hat. Published researcher and open-source creator. Woodworker, photographer and tinkerer on the side.</p>
    </div>
    <figure class="portrait">
      ${ctx.img("avatar", { alt: "Mark Kurtz", priority: true, sizes: "320px" })}
    </figure>
  </div>
  <div class="frame">
    <ul class="stats" role="list">${content.site.stats.map(({ value, label }) => `<li><b>${value}</b><span>${label}</span></li>`).join("")}</ul>
  </div>
</section>

<section class="section" aria-labelledby="doors-h">
  <div class="frame">
    <div class="section-h"><div><h2 class="h2" id="doors-h">Take it apart. Make it better.</h2><p class="section-intro">Same curiosity, different materials: code and math, wood and circuits, light.</p></div></div>
    <ul class="doors" role="list">
      ${DOORS.map(
        ([name, to, art, desc, ic]) => `<li class="door door--art">
        <img class="pos-right" src="${ctx.asset(`media/art/heroes/${art}.svg`)}" width="1920" height="660" alt="" loading="lazy" decoding="async">
        <div class="door-body">
          <span class="door-icon">${icon(ic)}</span>
          <h3 class="door-title"><a class="stretch" href="${ctx.href(to)}">${name}</a></h3>
          <p>${desc}</p>
          <span class="door-go" aria-hidden="true">Explore ${icon("arrow-right")}</span>
        </div>
      </li>`,
      ).join("\n      ")}
    </ul>
  </div>
</section>

${section({
  id: "built-h",
  cls: "section--tint",
  title: "Built in the open",
  intro: "Open-source projects I've created, from research libraries to everyday developer tools.",
  link: more(ctx.href("professional/software/"), "See all software"),
  body: homeRow(ctx, "software", ["llm-compressor", "guidellm", "speculators", "rustarium"]),
})}

${section({
  id: "stage-h",
  title: "Shared on stage",
  link: more(ctx.href("professional/speaking/"), "See all talks"),
  body: homeRow(ctx, "talk", [
    "genai-at-scale",
    "speculators-talk",
    "state-of-compression",
    "cerebras-ai-day",
  ]),
})}

${section({
  id: "pub-h",
  cls: "section--tint",
  title: "Published and patented",
  link: more(ctx.href("professional/research/"), "See all research"),
  body: homeRow(ctx, "paper", [
    "fp4-iclr-2026",
    "bf16-acl-2025",
    "activation-sparsity-icml-2020",
    "us-11797855",
  ]),
})}

${section({
  id: "made-h",
  title: "Made in the workshop",
  link: more(ctx.href("workshop/"), "See all projects"),
  body: homeRow(ctx, "project", [
    "furniture-series",
    "parametric-bin",
    "pet-shelf",
    "entryway-bench",
  ]),
})}

${section({
  id: "road-h",
  cls: "section--tint",
  title: "Captured on the road",
  link: more(ctx.href("studio/"), "See all studio work"),
  body: homeRow(ctx, "studio", [
    "antarctica-2024",
    "burning-man-2026",
    "greenland-eclipse-2026",
    "egypt-jordan-2025",
  ]),
})}

${section({
  id: "bench-h",
  title: "Written between projects",
  link: more(ctx.href("blog/"), "See all posts"),
  body: homeRow(ctx, "post", HOME_POSTS),
})}`,
});
