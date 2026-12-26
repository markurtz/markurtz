// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What a page about one thing (an album, a photo, a Lab project, a recipe, a post) shows in its
 * details view: one row of chips under the title, and what its Share menu copies.
 *
 * @module
 */

import { iconName, type IconName } from "@markurtz/icons";
import { useTranslations } from "../i18n/utils";
import { gearNamed, gearUse, type GearUse } from "./gear";
import { albumGearNames, gearKey, splitList, toolkitHref } from "./toolkit";
import { cap, fill, sectionName, stPlace } from "./cards";
import { absolute, OWNER } from "./config";
import type { Image, Post, Project, Recipe, Work } from "./content";
import { creditLine, embedFrame, type Attribution } from "./gallery";
import { longDate, unmark, type PageContext } from "./html";
import { placeHref, placeLabel, placesOf } from "./places";
import { duration } from "./recipe-units";
import { photoDetails, workPath, type ItemLink } from "./studio";
import { tagsOfPhoto, type PhotoTag } from "./tags";
import { entryPath } from "./entries";

/** One chip in a details view: a plain fact, or a link when it has `href`. */
export interface DetailChip {
  /** What it says. */
  readonly text: string;
  /** Where it goes, as a link relative to the page; a chip without one is a plain fact. */
  readonly href?: string | undefined;
  /** The glyph before the words. */
  readonly icon?: IconName | undefined;
  /** Words before the value, such as "Serves" before "6". */
  readonly label?: string | undefined;
  /** Attributes for the value, for a script that changes it (the recipe's servings). */
  readonly attrs?: Readonly<Record<string, string>> | undefined;
}

/** What a Share menu copies. */
export interface ShareTarget {
  /** The page's own address, absolute. */
  readonly page: string;
  /** An iframe of its embed page, for a photo or film that has one. */
  readonly embed?: string | undefined;
  /** The line that credits it. */
  readonly credit: string;
  /** What it is, for screen readers, such as the page's title. */
  readonly label: string;
}

const t = useTranslations();

/** Drops chips with nothing to say. */
const shown = (chips: readonly (DetailChip | false | undefined)[]): DetailChip[] =>
  chips.filter((c): c is DetailChip => Boolean(c && c.text));

/** The credit line for a page that isn't a photo or a film: its title, who made it, its address. */
export const pageCredit = (title: string, page: string): string =>
  fill("share.pageCredit", { title, url: page });

/**
 * The gear a page names from Toolkit, as chips: each opens Toolkit at that piece, with everything
 * the page used marked there.
 *
 * @param path The page's path, such as `lab/projects/kitchen-table/`.
 * @param icon The glyph before each.
 * @param use Its gear (for tests).
 */
const gearChips = (
  ctx: PageContext,
  path: string,
  icon: IconName,
  use: GearUse | undefined = gearUse(path),
): DetailChip[] =>
  (use?.gear ?? []).map((g) => ({
    text: g.name,
    href: toolkitHref(ctx, path, g.id),
    icon,
  }));

/**
 * An album's chips: where it was taken (each place linking its page), when, and the gear it was
 * taken and edited with, each shown once. The cameras, lenses and editor Toolkit lists link there.
 *
 * @param use Its gear in Toolkit (for tests).
 */
export const albumChips = (
  ctx: PageContext,
  s: Work,
  use: GearUse | undefined = gearUse(workPath(s)),
): DetailChip[] => {
  const places = placesOf(s);
  const editor = gearKey(s.editor);
  const all = gearChips(ctx, workPath(s), "camera", use);
  const gear = all.filter((c) => gearKey(c.text) !== editor);
  const edit = all.find((c) => gearKey(c.text) === editor);
  const linked = new Set((use?.gear ?? []).map((g) => gearKey(g.name)));
  const lead = stPlace(s, false);
  const placeChips = places.map(({ country, place }) => ({
    text: placeLabel(country, place),
    href: ctx.href(placeHref(country, place)),
    icon: "pin" as const,
  }));
  const same = (c: { readonly text: string }): boolean => c.text === lead;
  return shown([
    // The place the album names leads, with the link of the place page of the same name when
    // there is one: its pictures' other places follow, linked, and never replace it.
    ...(lead ? [{ text: lead, icon: "pin" as const, href: placeChips.find(same)?.href }] : []),
    ...placeChips.filter((c) => !same(c)),
    { text: s.dates },
    ...gear,
    // What the album names that Toolkit doesn't hold, such as a phone, as plain chips.
    ...albumGearNames(s, [])
      .filter((name) => !linked.has(gearKey(gearNamed(name)?.name ?? name)))
      .map((name) => ({ text: name, icon: "camera" as const })),
    edit ? { ...edit, icon: "monitor" as const } : { text: s.editor, icon: "monitor" as const },
  ]);
};

/**
 * A photo's camera or lens as a chip: Toolkit's name for it, opening Toolkit at it with the album's
 * gear marked, or the name as recorded when Toolkit doesn't list it.
 */
const gearChip = (
  ctx: PageContext,
  s: Work,
  name: string | undefined,
  icon: IconName = "camera",
): DetailChip => {
  const gear = name ? gearNamed(name) : undefined;
  return {
    text: gear?.name ?? name ?? "",
    href: gear && toolkitHref(ctx, workPath(s), gear.id),
    icon,
  };
};

/** A photo's or film's media record: a film's has no widths. */
type MediaFile = Omit<Image, "widths">;

/** The exposure settings of a photo in one chip's words, such as "1/1000 s · f/8 · ISO 200". */
const settingsOf = (record: MediaFile | undefined): string =>
  record?.exposure ? photoDetails({ exposure: record.exposure }).join(" · ") : "";

/**
 * Whom a credit names: a credit recorded whole ("Photo by Jane Doe") loses its own "Photo by", since
 * the chip adds it.
 */
const creditName = (credit: string): string => credit.replace(/^photo by\s+/i, "");

/**
 * A photo's or film's chips: where and when it was taken, its camera, lens, settings and editing software
 * (each Toolkit lists linked there), who took it (About, when it is Mark), its credit, its license (linked
 * to the Colophon's licenses), and its tags. A tag opens Studio's filter for it, or for the nearest
 * level above it the filter offers; a tag with neither is plain text.
 *
 * @param record The photo's media record, when it has one.
 * @param tags Every photo tag (for tests).
 */
export const photoChips = (
  ctx: PageContext,
  s: Work,
  key: string | undefined,
  record: MediaFile | undefined,
  tags?: readonly PhotoTag[],
): DetailChip[] => {
  const [taken] = photoDetails(record?.taken ? { taken: record.taken } : undefined);
  return shown([
    { text: stPlace(s, false), icon: "pin" as const },
    { text: taken ?? s.dates },
    gearChip(ctx, s, record?.camera),
    gearChip(ctx, s, record?.lens),
    { text: settingsOf(record) },
    gearChip(ctx, s, record?.software, "monitor"),
    // An HDR photo says so, with a link to what HDR means here and which browsers show it.
    { text: record?.hdr ? t("item.hdr") : "", href: ctx.href("colophon/#hdr-photos") },
    {
      text: record?.creator ?? "",
      href: record?.creator === OWNER ? ctx.href("about/") : undefined,
      icon: "user" as const,
    },
    { text: record?.credit ? fill("item.credit", { name: creditName(record.credit) }) : "" },
    { text: record?.license ?? "", href: ctx.href("colophon/#licenses") },
    ...(key ? tagsOfPhoto(key, tags) : []).map(({ tag, to }) =>
      to
        ? {
            text: tag.name,
            href: ctx.href(`studio/?tag=${to.value}#tag-${to.value}`),
            icon: "search" as const,
          }
        : { text: tag.name },
    ),
  ]);
};

/** A post's chips: its section and its topic. */
export const postChips = (p: Pick<Post, "section" | "sub">): DetailChip[] =>
  shown([{ text: sectionName(p.section), icon: iconName(p.section) }, { text: cap(p.sub) }]);

/** A post's one line under its title: its date and reading time (the page adds where it first ran). */
export const postLine = (p: Pick<Post, "date" | "read">): string =>
  `${longDate(p.date)} · ${fill("post.readTime", { n: p.read ?? 4 })}`;

/** Splits a list written as text ("a, b and c") into its entries. */
export const listOf = (text: string | undefined): string[] =>
  splitList(text ?? "").map((s) => s.charAt(0).toUpperCase() + s.slice(1));

/**
 * A Lab project's chips: its year, what kind of build it is, the gear it was made with (each linked
 * to its piece in Toolkit), its materials and its status.
 *
 * @param use Its gear in Toolkit (for tests).
 */
export const projectChips = (
  ctx: PageContext,
  w: Project,
  use: GearUse | undefined = gearUse(entryPath.project(w.slug)),
): DetailChip[] => {
  return shown([
    { text: String(w.year) },
    ...w.tags.map((tag) => ({ text: cap(tag) })),
    ...gearChips(ctx, entryPath.project(w.slug), "hammer", use),
    ...listOf(w.materials).map((m) => ({ text: m })),
    { text: w.badge ?? t("lab.finished") },
  ]);
};

/**
 * What a page's Share menu copies: its address and a credit line.
 *
 * @param title The page's title.
 * @param page Its whole address.
 */
export const pageShare = (title: string, page: string): ShareTarget => ({
  page,
  credit: pageCredit(title, page),
  label: title,
});

/** What an album's Share menu copies. */
export const albumShare = (s: Work): ShareTarget => pageShare(s.title, absolute(workPath(s)));

/**
 * What a photo's or film's Share menu copies: its page, an iframe of its embed page and its credit
 * line.
 *
 * @param link The item's page and embed page.
 * @param title What it is, for the embed and the credit line.
 * @param label What it is, for screen readers.
 */
export const itemShare = (
  link: Pick<ItemLink, "page" | "embed">,
  title: string,
  label: string,
  {
    film,
    ratio,
    creator,
    license,
  }: { readonly film: boolean; readonly ratio: number } & Attribution,
): ShareTarget => ({
  page: link.page,
  embed: unmark(embedFrame(link.embed, title, ratio, { creator })),
  credit: unmark(creditLine(title, film, link.page, { creator, license })),
  label,
});

/**
 * A recipe's chips: its course, cuisine, time and servings. The time is its total, which reading
 * the recipe works out whenever it has a prep or a cook time. The servings carry `data-rc-serves`,
 * so they scale with the recipe (src/scripts/recipe.ts); a yield stands without "Serves".
 *
 * @param course The course's name on the page.
 */
export const recipeChips = (
  r: Pick<Recipe, "total" | "yield" | "servings" | "cuisine">,
  course: string,
): DetailChip[] =>
  shown([
    { text: course, icon: "recipes" },
    { text: r.cuisine ?? "" },
    r.total !== undefined && { text: duration(r.total) },
    {
      label: r.yield ? undefined : t("recipe.servings"),
      text: r.yield ?? String(r.servings),
      attrs: { "data-rc-serves": "" },
    },
  ]);
