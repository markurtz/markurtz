// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Professional and its three lists, ported from the mock's build (page-review/professional/final.md).
 *
 * @module
 */

import { compactCard } from "../components/cards";
import {
  jumpBar,
  listTemplate,
  yearMarks,
  type Filter,
  type Group,
  type ListOptions,
} from "../components/list";
import { btn, hero, pageHeader, section, type Trail } from "../components/page-header";
import { content, paperById, repoById, talkById, type Role, type School } from "../content";
import { esc, icon, plain, slug, t, type PageContext } from "../html";
import {
  closedItems,
  postStrip,
  researchItems,
  softwareItems,
  talkItems,
  type Page,
} from "./shared";

/** A role's highlights as icon cards, from its `built` list. */
const BUILT = {
  software: (id: string): [string, string, string, string] => {
    const r = repoById(id);
    return ["code", "Software", r.name, `professional/software/#${r.id}`];
  },
  research: (id: string): [string, string, string, string] => {
    const p = paperById(id);
    return [
      "file",
      p.kind === "Patent" ? "Granted patent" : p.venue,
      plain(p.title),
      `professional/research/#${p.id}`,
    ];
  },
  talk: (id: string): [string, string, string, string] => {
    const k = talkById(id);
    return ["mic", k.venue, k.title, `professional/speaking/#${k.id}`];
  },
};

const builtHere = (ctx: PageContext, list: Role["built"] = []): string =>
  !list.length
    ? ""
    : `<div class="built"><h4 class="built-h">Built here</h4><ul class="view view--compact" role="list">${list
        .slice(0, 6)
        .map(({ kind, id }) => BUILT[kind](id))
        .map(
          ([ic, eye, title, to]) =>
            `<li>${compactCard(ctx, { href: ctx.href(to), eye, title, iconName: ic })}</li>`,
        )
        .join("")}</ul></div>`;

/** The year a role or school starts. */
const startYear = (r: Role | School): number => Number(/\d{4}/.exec(r.when)?.[0] ?? 0);
/** A role's or school's anchor. */
const anchor = (r: Role | School): string => r.id ?? slug(r.org);

/** The jump bar over a list of roles: one stop per start year. */
const roleJump = (list: readonly (Role | School)[], label: string): string => {
  const seen = new Map<number, { id: string; year: number; n: number }>();
  for (const r of list) {
    const y = startYear(r);
    const found = seen.get(y);
    if (found) found.n++;
    else seen.set(y, { id: anchor(r), year: y, n: 1 });
  }
  const jump = jumpBar(yearMarks([...seen.values()]), label);
  return jump ? `<div class="tl-row tl-row--solo">${jump}</div>` : "";
};

/** One role (or school) as a card, beside the year it started in the rail. */
const timelineItem = (
  ctx: PageContext,
  r: Role | School,
): string => `<section class="rail" id="${anchor(r)}" aria-label="${esc(r.org)}">
  <p class="rail-y" aria-hidden="true">${startYear(r)}</p>
  <article class="card role">
    <header class="role-head">
      <h3 class="role-org">${esc(r.org)}</h3>
      <span class="role-when">${r.when.includes("now") ? '<span class="status status--active">Now</span>' : ""}${esc(r.when.replace(" – ", "–"))}</span>
    </header>
    <ul class="tl-titles" role="list">${r.titles.map(({ title, when }) => `<li><b>${esc(title)}</b><span>${esc(when)}</span></li>`).join("")}</ul>
    ${"bullets" in r && r.bullets ? `<ul class="tl-bullets">${r.bullets.map((b) => `<li>${t(b)}</li>`).join("")}</ul>` : ""}
    ${"built" in r ? builtHere(ctx, r.built) : ""}
  </article>
</section>`;

/** Professional's landing page. */
export const professional = (ctx: PageContext): Page => ({
  title: "Professional",
  current: "professional/",
  description:
    "AI researcher, open-source engineer and speaker. Efficient AI at Red Hat; former CTO of Neural Magic.",
  body: `${pageHeader(ctx, {
    kicker: "Researcher · Engineer · Speaker",
    title: "Professional",
    lede: "AI research, open-source software and talks. Red Hat today; formerly CTO of Neural Magic.",
    actions: `${btn("#contact", "Work with me", "primary", "arrow-right")}<button class="btn" type="button" data-print>${icon("printer")} Download résumé</button>`,
  })}
<section class="section section--flush" aria-label="Sections">
  <div class="frame">
    <ul class="sp-grid3 sp-handlist subnav-cards" role="list">
      ${(
        [
          [
            "Software",
            "professional/software/",
            "code",
            `${content.software.length} repositories`,
            "Built in the open where I can.",
            "software",
          ],
          [
            "Research",
            "professional/research/",
            "file",
            "10 papers · 6 patent filings [confirm counts]",
            "Published and patented: ICML, ACL, ICLR and more.",
            "research",
          ],
          [
            "Speaking",
            "professional/speaking/",
            "mic",
            "28 recordings [confirm count]",
            "Shared on stage: keynotes, talks and webinars.",
            "speaking",
          ],
        ] as const
      )
        .map(
          ([name, to, ic, count, desc, art]) =>
            `<li class="sp-card" data-sc-hand="${art}"><div class="sp-body"><h2 class="sp-t"><span class="sp-ic">${icon(ic)}</span><a class="stretch" href="${ctx.href(to)}">${name}</a><span class="sp-go">${icon("arrow-right")}</span></h2><p class="sp-d">${desc}</p><p class="sp-c">${count}</p></div></li>`,
        )
        .join("\n      ")}
    </ul>
  </div>
</section>
${section({ id: "exp-h", title: "Experience", body: `${roleJump(content.roles, "Jump to a role")}<div class="roles">${content.roles.map((r) => timelineItem(ctx, r)).join("\n")}</div>` })}
${section({ id: "edu-h", title: "Education", body: `${roleJump(content.education, "Jump to a school")}<div class="roles">${content.education.map((e) => timelineItem(ctx, e)).join("\n")}</div>` })}
${postStrip(ctx, "professional")}`,
});

/** What a list page shows. */
export interface ListPage {
  readonly title: string;
  readonly kicker: string;
  readonly current: string;
  readonly trail?: Trail;
  readonly lede: string;
  readonly description?: string;
  readonly meta?: (ctx: PageContext) => string;
  readonly actions?: (ctx: PageContext) => string;
  readonly list: (ctx: PageContext) => ListOptions;
  readonly foot: (ctx: PageContext) => string;
}

/** A list page: header, then the shared list template (pinned band first), then its foot. */
export const listPage =
  (o: ListPage) =>
  (ctx: PageContext): Page => ({
    title: o.title,
    current: o.current,
    description: o.description ?? o.lede,
    body: `${hero(ctx, { ...(o.trail ? { trail: o.trail } : {}), kicker: o.kicker, title: o.title, lede: o.lede, meta: o.meta?.(ctx) ?? "", actions: o.actions?.(ctx) ?? "" })}
<section class="section section--list" aria-label="${esc(o.title)} list"><div class="frame">${listTemplate(o.list(ctx))}</div></section>
${o.foot(ctx)}`,
  });

const PRO: Trail = [["Professional", "professional/"]];

/** The Software list. */
export const softwareList = listPage({
  title: "Software",
  kicker: "Engineer · Builder · Maintainer",
  current: "professional/",
  trail: [...PRO, ["Software", ""]],
  lede: "Built in the open where I can. Free to use.",
  list: (ctx) => {
    const years = [...new Set(content.software.map((r) => r.year))].toSorted((a, b) => b - a);
    const filters: Filter[] = [
      ["status", "Active", "Active"],
      ["kind", "library", "Research libraries"],
      ["kind", "tool", "Developer tools"],
      ["status", "Archived", "Archived"],
      ["kind", "not-public", "Not public [confirm count]"],
    ];
    const groups: Group[] = [
      ...years.map((y): Group => [String(y), (i) => i.year === y]),
      ["[confirm: year]", (i) => Boolean(i.closed), "grid", true],
    ];
    return {
      noun: "repositories",
      items: [...softwareItems(ctx), ...closedItems()],
      groups,
      filters,
    };
  },
  foot: (ctx) => postStrip(ctx, "professional", "software"),
});

/** The Research list. */
export const researchList = listPage({
  title: "Research",
  kicker: "Researcher · Author · Inventor",
  current: "professional/",
  trail: [...PRO, ["Research", ""]],
  lede: "Published and patented: ICML, ACL, ICLR and more.",
  list: (ctx) => ({
    noun: "entries",
    view: "rc",
    items: researchItems(ctx),
    filters: [
      ["kind", "conference", "Conference papers"],
      ["kind", "preprint", "Preprints"],
      ["kind", "patent", "Patents"],
    ],
  }),
  foot: (ctx) => postStrip(ctx, "professional", "research"),
});

/** The Speaking list. */
export const speakingList = listPage({
  title: "Speaking",
  kicker: "Researcher · Speaker · Teacher",
  current: "professional/",
  trail: [...PRO, ["Speaking", ""]],
  lede: "Shared on stage: keynotes, talks and webinars.",
  list: (ctx) => ({
    noun: "recordings",
    pinLabel: "Featured",
    items: talkItems(ctx),
    filters: [
      ["kind", "talk", "Talks"],
      ["kind", "lecture", "Lectures"],
      ["kind", "webinar", "Webinars"],
      ["kind", "podcast", "Podcasts"],
    ],
  }),
  foot: (ctx) => postStrip(ctx, "professional", "speaking"),
});
