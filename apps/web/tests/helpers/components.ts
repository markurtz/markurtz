// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One working set of props for every component, from the real content: each component's own test starts from its sample, and the table tests render them all.
import { readdirSync } from "node:fs";
import { content, pageCopy, recipes, type Work } from "../../src/lib/content";
import { homeCard } from "../../src/lib/cards";
import { pageContext } from "../../src/lib/html";
import { addPlannedFilm, buildWork, PLANNED_FILM } from "./builders";
import { mount, renderComponent } from "./render";
import { postItems, softwareItems } from "../../src/lib/items";
import { itemLinks, photoAlt, workPath } from "../../src/lib/studio";
import { buildRecord } from "./builders";
import { SAMPLE_FILES, SAMPLE_LAYOUT } from "./page-sample";
import { WORLD } from "../../src/lib/map";
import { PLACE_COUNTRIES } from "./places";
import { toolbarWords } from "../../src/lib/page-toolbar";
import { kindNamed } from "@markurtz/content/kinds";
import { readPage } from "@markurtz/content/short";
import type { PageLayout } from "@markurtz/content/schema";

/** A component's file name, such as `Btn.astro`. */
export type ComponentName = string;

/** What a sample renders: props, slots, and the page it sits on. */
export interface Sample {
  readonly props: Record<string, unknown>;
  readonly slots?: Record<string, string>;
  readonly path?: string;
}

const ctx = pageContext("");
const first = <T>(list: readonly T[], test: (x: T) => boolean = () => true, what = "record"): T => {
  const found = list.find(test);
  if (!found) throw new Error(`The real content has no ${what} for this sample.`);
  return found;
};

/**
 * Two albums: one with a film still to come and several photos, one with photos only. They use the
 * sample Antarctica photo and two project placeholders, on a built album.
 */
export const PHOTO = "studio/albums/antarctica/01";
export const filmed: Work = buildWork({
  slug: "antarctica",
  title: "Antarctica",
  photos: [PHOTO, "lab/projects/coffee-table/01", "lab/projects/pet-shelf/01"],
  film: { key: addPlannedFilm(), dur: "1:00" },
});
export const photos: Work = buildWork({ photos: [PHOTO, "lab/projects/coffee-table/01"] });

/** A real YouTube id. */
export const YT = first(content.talks, (k) => Boolean(k.yt), "recorded talk").yt as string;

const links = itemLinks(pageContext(workPath(filmed)), filmed);
const items = softwareItems();

/** Every component in src/components, by file name. */
export const COMPONENTS: readonly ComponentName[] = readdirSync("src/components")
  .filter((f) => f.endsWith(".astro"))
  .toSorted();

/** Each component's sample props. */
export const SAMPLES: Readonly<Record<ComponentName, Sample>> = {
  "ArtPic.astro": {
    props: { kind: "covers", name: "speaking", width: 640, height: 360, lazy: true },
  },
  "Btn.astro": {
    props: { href: "about/", label: "About", kind: "primary", lead: "camera", icon: "arrow-right" },
  },
  "ClientPortal.astro": { props: {}, path: "studio/clients/" },
  "CompactCard.astro": {
    props: { card: { href: "x/", eye: "Talk · 2024", title: "A talk", thumb: PHOTO } },
  },
  "Ext.astro": { props: {} },
  "CookAmount.astro": { props: { amount: { from: 2, unit: "cup" }, ing: 0 } },
  "CookItem.astro": {
    props: {
      item: { name: "flour", amount: { from: 2, unit: "cup" }, optional: false, note: "sifted" },
      k: 0,
    },
  },
  "CookScale.astro": { props: {} },
  "CookStepWords.astro": {
    props: {
      step: {
        n: 1,
        uses: [0],
        parts: [
          { kind: "text", text: "Whisk the " },
          { kind: "ingredient", index: 0 },
          { kind: "text", text: " with a " },
          { kind: "tool", name: "whisk" },
          { kind: "text", text: " for " },
          { kind: "timer", amount: { from: 2, unit: "minutes" } },
        ],
      },
      items: [{ name: "flour", amount: { from: 2, unit: "cup" }, optional: false }],
    },
  },
  "DetailActs.astro": {
    props: {
      chips: [{ text: "2024" }],
      chipsLabel: "About this album",
      actions: '<a class="btn" href="https://example.com/plans">Get the plans</a>',
      share: { page: "https://markurtz.com/x/", credit: "Credit", label: "Antarctica" },
    },
  },
  "DetailChips.astro": {
    props: {
      chips: [
        { text: "Hawaii", icon: "pin", href: "studio/places/united-states/" },
        { text: "2024" },
        { text: "6", label: "Serves", attrs: { "data-rc-serves": "" } },
      ],
      label: "About this album",
    },
  },
  "CookDock.astro": { props: {}, path: "lab/recipes/" },
  "DetailTabs.astro": {
    props: {
      label: "Parts of this project",
      tabs: [
        { id: "overview", label: "Overview", icon: "book" },
        { id: "downloads", label: "Downloads", icon: "download", count: 2 },
      ],
    },
  },
  "DetailTop.astro": {
    props: {
      up: ["Studio", "studio/"],
      title: "Antarctica",
      mode: "behind",
      cover: { img: PHOTO },
      chips: [{ text: "2024" }],
      share: { page: "https://markurtz.com/x/", credit: "Credit", label: "Antarctica" },
    },
    path: "studio/albums/antarctica/",
  },
  "FilmTag.astro": { props: { film: ctx.film(PLANNED_FILM), label: "Film" } },
  "Held.astro": { props: { text: "Plain ⟦held⟧" } },
  "HomeCard.astro": { props: { card: homeCard(ctx, "talk", first(content.talks).id, 0) } },
  "HomeRow.astro": {
    props: { kind: "software", keys: content.software.slice(0, 3).map((r) => r.id) },
  },
  "Img.astro": { props: { key: PHOTO, alt: "A photo" } },
  "ItemCard.astro": { props: { card: (items[0] as (typeof items)[number]).card, withId: true } },
  "JumpBar.astro": {
    props: {
      label: "Jump to",
      marks: [
        { id: "y2024", label: "2024", at: 0 },
        { id: "y2023", label: "2023", at: 0.5, n: 3 },
        { id: "y2022", label: "2022", at: 1 },
      ],
    },
  },
  "LinkBtn.astro": {
    props: {
      copy: "https://markurtz.com/x/",
      embed: "https://markurtz.com/embed/x/",
      label: "Photo 1",
      local: "x/",
    },
  },
  "ListPage.astro": {
    props: {
      kind: "software",
      copy: pageCopy("software"),
      items,
    },
    slots: { default: "<p>Body</p>" },
    path: "professional/software/",
  },
  "ListTemplate.astro": {
    props: { noun: "post", items: postItems().slice(0, 4) },
    path: "blog/",
  },
  "Lockup.astro": { props: {} },
  "EmptyState.astro": {
    props: { title: "No notes posted right now.", icon: "blog", link: ["blog/", "See my posts"] },
  },
  "MessageView.astro": {
    props: {
      art: "link-expired",
      title: "Gone, but not lost",
      lede: "Ask whoever sent it to you for a new one.",
    },
    slots: { default: '<div class="actions"><a href="studio/">Go to Studio</a></div>' },
  },
  "BlogListPage.astro": { props: { list: "notes", copy: pageCopy("notes") }, path: "blog/notes/" },
  "Logo.astro": { props: { name: "speculators" } },
  "PlaceList.astro": {
    props: { id: "places-h", title: "Every place", countries: PLACE_COUNTRIES },
    path: "studio/map/",
  },
  "PlacePage.astro": {
    props: { country: PLACE_COUNTRIES[0] },
    path: "studio/places/italy/",
  },
  "StudioMap.astro": {
    props: {
      view: WORLD,
      pins: [
        {
          label: "Rome, Italy",
          href: "studio/places/italy/rome/",
          pin: [41.89, 12.51],
          albums: ["a", "b"],
        },
        { label: "Jordan", href: "studio/places/jordan/", pin: [30.33, 35.44], albums: ["c"] },
      ],
      visited: new Map([["Italy", [[41.89, 12.51]]]]),
      list: "places-h",
      label: "Studio",
    },
  },

  "Chip.astro": {
    props: { href: "software/#guidellm", logo: "guidellm", label: "GuideLLM" },
    slots: { default: "GuideLLM" },
  },
  "LogoInk.astro": { props: { logo: "speculators" } },
  "RoleChip.astro": { props: { org: "neural-magic" } },
  "LogoTile.astro": { props: { logo: "speculators" } },
  "More.astro": { props: { href: "blog/", label: "All posts" } },
  "PageHeader.astro": {
    props: {
      trail: [["Professional", "professional/"]],
      title: "Software",
      lede: "Lede",
    },
    path: "professional/software/",
  },
  "Pager.astro": { props: { prev: ["Photo 1", "1/"], next: ["Photo 3", "3/"] } },
  "PhotoCard.astro": {
    props: {
      href: "x/",
      eye: "Studio",
      title: "Album",
      desc: "Desc",
      photos: [PHOTO],
      count: "3 photos",
    },
  },
  "AboutPanel.astro": {
    props: {
      id: "about",
      about: {
        caption: "Kayaks among the ice",
        tags: [
          { group: "who", names: ["Ali"] },
          { group: "what", names: ["Penguin"] },
        ],
        place: { name: "Port Lockroy", country: "Antarctica", pin: [-64.8, -63.5] },
        taken: ["Canon EOS R8", "f/8"],
        section: "Kayaking",
      },
    },
  },
  "PostBody.astro": {
    props: {
      path: "blog/posts/sample-post",
      layout: readPage(
        {
          body: [
            { text: "The *opening* words.\n\nA second paragraph." },
            { section: "A part" },
            { media: [3, 4], caption: "Kayaks" },
            { text: "More." },
          ],
        },
        kindNamed("post").shape,
      ).page as unknown as PageLayout,
    },
  },
  "PageToolbar.astro": {
    props: {
      id: "page-q",
      facets: [
        {
          id: "who",
          label: "Who",
          values: [
            { value: "Ali", label: "Ali", n: 2 },
            { value: "Sam", label: "Sam", n: 1 },
          ],
        },
        { id: "what", label: "What", values: [] },
        { id: "scene", label: "Scene" },
      ],
      words: toolbarWords(),
    },
  },
  "PageTimeline.astro": {
    props: {
      path: "studio/albums/antarctica",
      record: buildRecord({ files: [SAMPLE_FILES[0] as (typeof SAMPLE_FILES)[number]] }),
      layout: {
        ...SAMPLE_LAYOUT,
        sections: [],
        blocks: SAMPLE_LAYOUT.blocks.filter((b) => b.id === "arrival"),
      },
      caption: filmed.title,
      alt: (n: number) => photoAlt(filmed, n),
      links: (n: number) => ({ ...links(n), label: `photo ${n}` }),
    },
    path: workPath(filmed),
  },
  "PageBlock.astro": {
    props: {
      block: {
        id: "where",
        type: "place",
        places: [{ name: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] }],
        look: "map-card",
      },
      width: 3,
      layout: SAMPLE_LAYOUT,
      items: [],
      cell: "b:where",
    },
  },
  "PageTile.astro": {
    props: {
      item: { id: 1, kind: "photo", key: PHOTO, w: 3, h: 2 },
      width: 1,
      caption: filmed.title,
      alt: "Penguins",
      cell: "i:1",
    },
  },
  "PlaceMap.astro": {
    props: {
      places: [
        { name: "Ushuaia", country: "Argentina", pin: [-54.8, -68.3] },
        { name: "Port Lockroy", country: "Antarctica", pin: [-64.8, -63.5] },
      ],
      route: true,
      label: "Ushuaia → Port Lockroy",
    },
  },
  "PostEntry.astro": { props: { post: first(content.posts) } },
  "PostStrip.astro": { props: { section: "lab" } },
  "RecipeTick.astro": {
    props: {},
    slots: { default: '<input type="checkbox" class="rc-tick" /><span>2 cups flour</span>' },
  },
  "ProjectCard.astro": { props: { project: first(content.projects), withId: true } },
  "Prose.astro": { props: { page: "about" } },
  "RecipeCard.astro": { props: { recipe: first(recipes), withId: true } },
  "RepoCard.astro": { props: { repo: first(content.software), withId: true } },
  "ResearchEntry.astro": { props: { paper: first(content.research), withId: true } },
  "RowCard.astro": {
    props: { cls: "x", title: "A row", href: "x/", id: "a-row" },
    slots: {
      top: "<span>Facts</span>",
      desc: '<p class="row-desc">One line.</p>',
      action: "<button>Cite</button>",
    },
  },
  "RoleTimeline.astro": { props: { list: content.roles } },
  "Section.astro": {
    props: { id: "s", title: "Section", intro: "Intro", more: ["blog/", "All posts"] },
    slots: { default: "<p>Body</p>" },
  },
  "Dock.astro": {
    props: { kind: "pick", label: "Picked" },
    slots: { bar: "<p>3 picked</p>", default: "<p>Everything picked</p>" },
  },
  "ShareButton.astro": {
    props: {
      share: {
        page: "https://markurtz.com/x/",
        embed: '<iframe src="https://markurtz.com/embed/x/"></iframe>',
        credit: "Photo 1. Photo by Mark Kurtz, CC BY-NC 4.0. https://markurtz.com/x/",
        label: "Photo 1",
      },
    },
  },
  "DownloadButton.astro": {
    props: {
      label: "Kitchen table",
      files: [
        {
          href: "https://media.markurtz.com/lab/projects/kitchen-table/01/0123abcd/plans.pdf",
          name: "plans.pdf",
          title: "The plans",
          kind: "pdf",
          bytes: 2_400_000,
          pages: 14,
        },
        {
          href: "https://media.markurtz.com/lab/projects/kitchen-table/02/0123abcd/top.step",
          name: "top.step",
          kind: "file",
          bytes: 84_000,
        },
      ],
      links: [["Get the plans", "https://example.com/plans"]],
    },
  },
  "SiteFooter.astro": { props: {} },
  "SiteHeader.astro": { props: { current: "professional/" } },
  "SmallCard.astro": {
    props: {
      card: {
        href: ctx.href("lab/experiments/four-bit/"),
        eye: "2026",
        title: "Does 4-bit hold up?",
      },
    },
  },
  "StudioCard.astro": { props: { work: photos, withId: true } },
  "UpTitle.astro": { props: { up: ["Studio", "studio/"], title: "Antarctica ⟦2024⟧" } },
  "ProfileButtons.astro": { props: {} },
  "SectionTabs.astro": { props: { section: "lab" }, path: "lab/recipes/" },
  "TabBand.astro": {
    props: {
      label: "Professional",
      lead: { label: "Professional", icon: "professional", path: "professional/" },
      tabs: [
        { label: "Software", icon: "code", path: "professional/software/", count: 11 },
        { label: "Research", icon: "research", path: "professional/research/" },
      ],
    },
    path: "professional/software/",
  },
  "TagLabel.astro": { props: { tag: { text: "Talk", lead: "mic" } } },
  "TalkCard.astro": { props: { talk: first(content.talks), withId: true } },
  "ToolkitCard.astro": {
    props: { path: "studio/albums/antarctica/" },
    path: "studio/albums/antarctica/",
  },
  "VideoButton.astro": { props: { id: YT, title: "A talk" } },
};

type Component = Parameters<typeof renderComponent>[0];

/** Imports a component by file name. */
export const componentOf = async (name: ComponentName): Promise<Component> =>
  ((await import(`../../src/components/${name}`)) as { default: Component }).default;

/**
 * Renders a component's sample into the test's document, with some props changed.
 *
 * @returns The document's body.
 */
export const mountSample = async (
  name: ComponentName,
  props: Record<string, unknown> = {},
  path?: string,
  slots?: Record<string, string>,
): Promise<HTMLElement> => {
  const s = SAMPLES[name] as Sample;
  return mount(await componentOf(name), { ...s.props, ...props }, path ?? s.path, slots ?? s.slots);
};
