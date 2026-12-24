// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What each kind of card shows, worked out from content: the components in src/components draw
 * them. Words come from the interface strings (src/i18n/ui.ts).
 *
 * @module
 */

import type { IconName } from "@markurtz/icons";
import { useTranslations } from "../i18n/utils";
import type { Profile } from "../site.config";
import type { UiKey } from "../i18n/ui";
import {
  COMING_SOON,
  content,
  labProjects,
  paperById,
  postByKey,
  projectBySlug,
  repoById,
  talkById,
  workPath,
  workBySlug,
  type Download,
  type Paper,
  type Post,
  type Project,
  type Recipe,
  type Work,
} from "./content";
import { CARD_ART, ownPicture, placeholder, projectSet, researchSet } from "./card-art";
import { month, plain, posterKey, unmark, type PageContext } from "./html";
import { logoOf } from "./assets";
import { builtOf, paperLinks, repoName, yearOf } from "./entries";
import { citesOf } from "./metrics";
import { duration } from "./recipe-units";
import type { HomeCard as HomeCardKind } from "@markurtz/content/rows";

/** The card Home draws for an entry. */
export type HomeKind = HomeCardKind;

const t = useTranslations();

/** An interface string with `{name}` slots filled in. */
export const fill = (key: UiKey, values: Record<string, string | number>): string =>
  fillIn(t(key), values);

/** Fills a page's own words, such as "Built at {value}", the way `fill` fills the site's. */
export const fillIn = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (m, name: string) => String(values[name] ?? m));

/**
 * A profile elsewhere, by its service's name in src/site.config.ts.
 *
 * @throws When the site config lists no such profile, so a renamed one fails the build.
 */
export const profileOf = (name: string): Profile => {
  const found = content.site.profiles.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} profile in src/site.config.ts`);
  return found;
};

/** Capitalizes the first letter. */
export const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** A site section's name: Professional, Lab or Studio. */
export const sectionName = (section: string): string => t(`nav.${section}` as UiKey);

/** A talk's date line: "Oct 2025" when its month or day is known, else its year. */
export const talkWhen = (k: { readonly date: string }): string =>
  k.date.length === 4 ? k.date : month(`${k.date.slice(0, 7)}-01`);

/** A talk's kind as its card names it: Talk, Lecture, Webinar or Podcast. */
export const talkKind = (k: { readonly tags: readonly string[] }): string =>
  cap(k.tags[0] ?? "talk");

/** The label of a talk's event link: Event page, Session page, Episode page or Event post. */
export const eventLabel = (k: {
  readonly eventKind?: "event" | "session" | "episode" | "post" | undefined;
}): string => t(`talk.${k.eventKind ?? "event"}` as UiKey);

/** A venue's part that names who else gave the talk: "with …", "co-presented …", "moderated …". */
const PEOPLE = /^(with |co-presented|moderated|I moderated)/i;

/**
 * A talk's venue in two lines: where it was ("Red Hat AI Day of Learning"), and who I gave it with
 * ("With Megan Flynn"), when the venue names anyone after a " · ".
 *
 * @param venue The talk's venue, as its file writes it.
 */
export const talkLines = (venue: string): { where: string; who?: string } => {
  const parts = venue.split(" · ");
  const people = parts.filter((p) => PEOPLE.test(p)).join(" · ");
  const where = parts.filter((p) => !PEOPLE.test(p)).join(" · ");
  return people ? { where, who: people.charAt(0).toUpperCase() + people.slice(1) } : { where };
};

/** Where a software card links: its repository on GitHub, or its own page when it isn't open source. */
export const repoUrl = (r: {
  readonly repo?: string | undefined;
  readonly url?: string | undefined;
}): string => r.url ?? `https://github.com/${r.repo ?? ""}`;

/** Where a research entry's card goes: its PDF on the media host, else its first link off-site. */
export const researchLink = (p: {
  readonly pdf?: string | undefined;
  readonly links?: Readonly<Record<string, string | number>> | undefined;
}): { href: string; external: boolean } | undefined => {
  if (p.pdf) return { href: p.pdf, external: false };
  const url = paperLinks(p)[0]?.url;
  return url === undefined ? undefined : { href: url, external: true };
};

/** A file's size as people read it: 840 KB, 4.5 MB, 1.2 GB. */
export const sizeText = (bytes: number): string => {
  const units = ["KB", "MB", "GB"] as const;
  let size = bytes / 1000;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit++;
  }
  return `${size < 10 ? Math.max(0.1, Math.round(size * 10) / 10) : Math.round(size)} ${units[unit]}`;
};

/** What a download is, for the line under its name: its type, a PDF's pages and its size. */
export const downloadLine = (d: Download): string =>
  [
    d.name.includes(".") ? (d.name.split(".").at(-1) as string).toUpperCase() : "",
    d.pages === undefined
      ? ""
      : d.pages === 1
        ? t("download.page")
        : fill("download.pages", { n: d.pages }),
    sizeText(d.bytes),
  ]
    .filter(Boolean)
    .join(" · ");

/** A paper's or patent's venue line, as its record gives it ("Granted patent", "Patent application"). */
/** Where a paper appeared; a granted patent's badge already says it, so it shows no venue. */
export const venueOf = (p: { kind: string; venue: string }): string =>
  p.kind === "Patent" && p.venue === "Granted patent" ? "" : p.venue;

/** A Lab project's field as text. */
export const projectField = (
  w: Project,
  key: "title" | "year" | "desc" | "files",
  value: string | number | undefined = w[key],
): string => (value === undefined || value === "" ? "" : String(value));

/** A Studio work's place: the short area where there is one. */
export const stPlace = (s: Work, short = true): string => (short && s.area) || s.place;

/** The line over a Studio title: place and year. */
export const stLine = (s: Work): string => `${stPlace(s)} · ${s.shown ?? s.year}`;

/**
 * The one picture that stands for a work: its first photo, else its film's poster. The content
 * loader gives every work without a film at least one photo (a video's thumbnail, or the
 * coming-soon placeholder), so a film-only work is the only one that needs the poster.
 */
export const coverKey = (s: Work): string =>
  s.photos[0] ?? (s.film ? posterKey(s.film.key) : COMING_SOON);

/** Where a post lives: its page here, or the original elsewhere. */
export const postUrl = (ctx: PageContext, p: Post): string =>
  p.hosted ? ctx.href(`blog/${p.slug}/`) : (p.url ?? ctx.href("blog/"));

/** A post that links to another site: external and not archived. */
export const postExternal = (p: Post): boolean => !p.hosted && Boolean(p.url);

/** Where a post's link goes, by its host, for its link text: "Medium", or an archived copy. */
const POST_HOSTS: Readonly<Record<string, string>> = {
  "medium.com": "Medium",
  "www.reddit.com": "Reddit",
  "reddit.com": "Reddit",
  "developers.redhat.com": "Red Hat Developer",
};
const ARCHIVE_HOST = "web.archive.org";

/** Whether an external post's link is a copy on the Internet Archive. */
export const postArchivedCopy = (p: Post): boolean =>
  Boolean(p.url) && new URL(p.url as string).hostname === ARCHIVE_HOST;

/** An external post's link text: "Read on Medium", or "Read the archived copy". */
export const postLinkText = (p: Post): string =>
  postArchivedCopy(p)
    ? t("post.readArchived")
    : fill("post.readOn", {
        source: POST_HOSTS[p.url ? new URL(p.url).hostname : ""] ?? p.source ?? "",
      });

/** A post's key for lookups: its slug, or its title when it is external. */
export const postKey = (p: Post): string => p.slug ?? p.title;

/** Posts newest first. */
export const newest = (list: readonly Post[]): Post[] =>
  [...list].toSorted((a, b) => b.date.localeCompare(a.date));

/** A label with an icon before or after its words. */
export interface Tag {
  readonly text: string;
  readonly lead?: IconName;
  readonly trail?: IconName;
}

/** What a compact card shows: a thumbnail or an icon tile, then eyebrow and title. */
export interface CompactCard {
  readonly href: string;
  readonly eye: string;
  readonly title: string;
  readonly thumb?: string;
  readonly iconName?: IconName;
  /** A project's own logo, shown in place of the icon. */
  readonly logo?: string | undefined;
  readonly external?: boolean;
}

/** What a small card shows: no image, a one-line eyebrow and a two-line title. */
export interface SmallCard {
  /** Where it links; a card with no link (a coming-soon placeholder) is text only. */
  readonly href?: string;
  readonly eye: string;
  readonly title: string;
}

/** A Lab project as a small card: its year (or its badge), then the title. */
export const projectSmall = (ctx: PageContext, w: Project): SmallCard => ({
  href: ctx.href(`lab/projects/${w.slug}/`),
  eye: w.badge ?? projectField(w, "year"),
  title: projectField(w, "title"),
});

/** A paper's citation, for the Cite button: a guess keeps its words, a missing fact is left out. */
export const citation = (p: Paper): string =>
  unmark(`${plain(p.authors)}. ${plain(p.title)}. ${p.venue}, ${yearOf(p.date)}.`);

/** A recipe's card line: its total time, then what it serves or makes. */
export const recipeFactsLine = (r: Recipe): string =>
  [r.total ? duration(r.total) : "", r.yield ?? fill("recipe.serves", { n: r.servings })]
    .filter(Boolean)
    .join(" · ");

/** The first sentence of a description, ending in its own punctuation, or a full stop if none. */
export const firstLine = (text: string): string => {
  const first = (/^.*?[.!?…](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim()).trim();
  return !first || /[.!?…]$/.test(first) ? first : `${first}.`;
};

/** What a home card shows: 16:9 media with a type pill, a one-line eyebrow and a two-line title. */
export interface HomeCard {
  readonly href: string;
  /**
   * A photo by key, or a generated cover by name; a project's cover shows its own logo in place of
   * the drawing's center.
   */
  readonly media: { readonly img?: string; readonly cover?: string; readonly logo?: string };
  readonly eye: string;
  readonly title: string;
  readonly tag?: Tag | undefined;
  readonly play?: boolean;
  readonly external?: boolean;
}

/** How high a record ranks on Home: its priority, or 3 when it's pinned on a list with none, else 1. */
export const homeLevel = (r: {
  readonly priority?: 1 | 2 | 3 | undefined;
  readonly pin?: boolean | undefined;
}): number => r.priority ?? (r.pin ? 3 : 1);

/** A Home row's cards in its sort: the highest level first, then in list order (newest first). */
const bySort = <T extends { readonly r: Parameters<typeof homeLevel>[0] }>(
  list: readonly T[],
): T[] =>
  list
    .map((c, i) => ({ c, i }))
    .toSorted((a, b) => homeLevel(b.c.r) - homeLevel(a.c.r) || a.i - b.i)
    .map(({ c }) => c);

/** A Home row's candidates, in list order, with the key each is named by. */
const homeCandidates = (
  kind: HomeKind,
): readonly { readonly r: Parameters<typeof homeLevel>[0]; readonly key: string }[] => {
  switch (kind) {
    case "software":
      return content.software.map((r) => ({ r, key: r.id }));
    case "talk":
      return content.talks.map((r) => ({ r, key: r.id }));
    case "paper":
      return content.research.map((r) => ({ r, key: r.id }));
    case "project":
      // A project has an entry per part; its first part stands for it.
      return labProjects().map((r) => ({ r, key: r.slug }));
    case "studio":
      return content.studio.map((r) => ({ r, key: r.slug }));
    case "post":
      return content.posts.map((r) => ({ r, key: r.slug ?? r.title }));
  }
};

/**
 * The records a Home row shows, the highest level first (3, then 2, then 1) and the newest first
 * within a level. Home's own file may pick them by hand, and they show in that same order; a row
 * it doesn't pick reaches down a level only when the one above hasn't enough.
 *
 * @param kind The row's kind.
 * @param picks The ids, slugs or post titles Home's file names for the row, if any.
 * @param n How many a row shows when nothing is named.
 * @param file What names them, for the message when one is missing: Home's page.yaml.
 * @returns Their ids, slugs or (for an external post) titles.
 * @throws When a named record doesn't exist, so a typo fails the build.
 */
export const homePicks = (
  kind: HomeKind,
  picks?: readonly string[],
  n = 3,
  file = "Home",
): string[] => {
  const all = homeCandidates(kind);
  if (picks) {
    const known = new Set(all.map((c) => c.key));
    const missing = picks.filter((k) => !known.has(k));
    if (missing.length > 0) throw new Error(`${file} picks no ${kind} named ${missing.join(", ")}`);
    // Picked by hand, shown in the same order as a row by rule: nothing is ordered by hand.
    const picked = new Set(picks);
    return bySort(all.filter((c) => picked.has(c.key))).map(({ key }) => key);
  }
  return bySort(all)
    .slice(0, n)
    .map(({ key }) => key);
};

/**
 * The drawing a post without a photo shows: an explainer or a note takes its list's three, any
 * other post the post set's three, each in turn by its place in the row, so cards side by side
 * never show the same one.
 *
 * @param p The post.
 * @param i Its place in the row.
 */
export const postCover = (p: Pick<Post, "list">, i = 0): string =>
  placeholder(p.list === "explainers" ? "explainer" : p.list === "notes" ? "note" : "post", i);

/** Every drawing a post card can show, as postCover picks them. */
export const POST_ART = [...CARD_ART.post, ...CARD_ART.explainer, ...CARD_ART.note] as const;

/**
 * The home card for one record.
 *
 * @param ctx The page's link helpers.
 * @param kind The record's kind.
 * @param key Its id, slug or (for an external post) title.
 * @param i Its place in the row, which picks a cover where it has no photo.
 */
export const homeCard = (ctx: PageContext, kind: HomeKind, key: string, i: number): HomeCard => {
  const cover = (name: string): { cover: string } => ({ cover: `${name}-${(i % 3) + 1}` });
  switch (kind) {
    case "software": {
      const r = repoById(key);
      const logo = logoOf(r.id);
      const { owner, name } = repoName(r);
      return {
        href: ctx.href(`professional/software/#${r.id}`),
        media:
          logo === "none" ? { cover: placeholder("software", i) } : { ...cover("software"), logo },
        tag: r.lang ? { text: r.lang } : undefined,
        eye: `${owner} · ${r.role}`,
        title: name,
      };
    }
    case "talk": {
      const k = talkById(key);
      return {
        href: ctx.href(`professional/speaking/#${k.id}`),
        media: k.yt
          ? { img: `yt-${k.yt}` }
          : k.img
            ? { img: k.img }
            : { cover: placeholder("talk", i) },
        play: Boolean(k.yt),
        eye: `${talkKind(k)} · ${talkWhen(k)}`,
        title: k.title,
      };
    }
    case "paper": {
      const p = paperById(key);
      const cites = citesOf(p);
      return {
        href: ctx.href(`professional/research/#${p.id}`),
        media: { cover: placeholder(researchSet(p.kind), i) },
        tag: { text: p.kind },
        eye: [venueOf(p), cites ? fill("card.citations", { n: cites }) : ""]
          .filter(Boolean)
          .join(" · "),
        title: plain(p.title),
      };
    }
    case "project": {
      const w = projectBySlug(key);
      return {
        href: ctx.href(`lab/projects/${w.slug}/`),
        media: ownPicture(w.img) ? { img: w.img } : { cover: placeholder(projectSet(w.type), i) },
        tag: w.badge ? { text: w.badge } : undefined,
        eye: projectField(w, "year"),
        title: projectField(w, "title"),
      };
    }
    case "studio": {
      const s = workBySlug(key);
      return {
        href: ctx.href(workPath(s)),
        media:
          coverKey(s) === COMING_SOON ? { cover: placeholder("album", i) } : { img: coverKey(s) },
        tag: s.film ? { text: t("card.film"), lead: "play" } : undefined,
        eye: stLine(s),
        title: s.title,
      };
    }
    case "post": {
      const p = postByKey(key);
      return {
        href: postUrl(ctx, p),
        external: postExternal(p),
        media: p.img ? { img: p.img } : { cover: postCover(p, i) },
        // An external post always names its source (the schema needs one).
        tag: p.hosted ? undefined : { text: p.source as string, trail: "arrow-up-right" },
        eye: `${sectionName(p.section)} · ${month(p.date)}`,
        title: p.title,
      };
    }
  }
};

/**
 * The posts a page's closing row shows, Latest from the blog: the newest of its tab (its
 * sub-section), then, while there are fewer than three, the newest of its section, then the
 * newest of all.
 */
export const stripPosts = (section: string, sub = ""): string[] => {
  const tab = (p: Post): boolean => p.section === section && (!sub || p.sub === sub);
  const mine = (p: Post): boolean => p.section === section && !tab(p);
  return [
    ...newest(content.posts.filter(tab)),
    ...newest(content.posts.filter(mine)),
    ...newest(content.posts.filter((p) => p.section !== section)),
  ]
    .slice(0, 3)
    .map(postKey);
};

/** A role's or school's highlights as compact cards, from its `built` list: six at most. */
export const builtCards = (ctx: PageContext, addresses: readonly string[] = []): CompactCard[] =>
  builtOf(addresses)
    .slice(0, 6)
    .map(({ kind, id }) => {
      if (kind === "software") {
        const r = repoById(id);
        return {
          href: ctx.href(`professional/software/#${r.id}`),
          eye: t("role.software"),
          title: repoName(r).name,
          iconName: "code",
          logo: logoOf(r.id) === "none" ? undefined : r.id,
        };
      }
      if (kind === "research") {
        const p = paperById(id);
        return {
          href: ctx.href(`professional/research/#${p.id}`),
          eye: venueOf(p) || p.kind,
          title: plain(p.title),
          iconName: "file",
        };
      }
      if (kind === "project") {
        const w = projectBySlug(id);
        return {
          href: ctx.href(`lab/projects/${w.slug}/`),
          eye: t("role.project"),
          title: projectField(w, "title"),
          iconName: "hammer",
        };
      }
      const k = talkById(id);
      return {
        href: ctx.href(`professional/speaking/#${k.id}`),
        eye: k.venue,
        title: k.title,
        iconName: "mic",
      };
    });

/** The year a role or school starts. */
export const startYear = (r: { readonly date: string }): number => yearOf(r.date);
