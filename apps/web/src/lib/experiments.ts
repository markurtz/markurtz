// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What an experiment's page shows beside its words: its chips, and the pages it goes with as
 * picture cards.
 *
 * @module
 */

import { useTranslations } from "../i18n/utils";
import { builtCards, homeCard, type HomeCard, type HomeKind } from "./cards";
import { placeholder } from "./card-art";
import { ContentError, type Experiment } from "./content";
import { builtOf } from "./entries";
import type { DetailChip } from "./details";
import type { PageContext } from "./html";
import { routes } from "./routes";

const t = useTranslations();

/** The words for each section, as its card's eyebrow. */
const SECTIONS: Readonly<Record<string, string>> = {
  professional: t("nav.professional"),
  lab: t("nav.lab"),
  studio: t("nav.studio"),
  blog: t("nav.blog"),
};

/** An experiment's chips: how it stands, then its tags. */
export const experimentChips = (e: Pick<Experiment, "status" | "tags">): DetailChip[] => [
  { text: e.status, icon: "experiments" },
  ...e.tags.map((text) => ({ text })),
];

/** The Home card kind for each kind a role's highlights name. */
const HOME_KIND: Readonly<Record<string, HomeKind>> = {
  software: "software",
  research: "paper",
  talk: "talk",
  project: "project",
};

/**
 * The pages an experiment goes with, as picture cards like Home's: software, papers, talks and
 * projects as a role's highlights name them, with their own pictures, and any other page of the
 * site by its title, with one of the experiment drawings.
 *
 * @param ctx The experiment's page, for its links.
 * @param e The experiment.
 * @throws ContentError when an address is no page of the site.
 */
export const relatedCards = (
  ctx: PageContext,
  e: Pick<Experiment, "slug" | "related">,
): HomeCard[] =>
  e.related.map((address, i) => {
    const [path = "", hash] = address.slice(1).split("#");
    const [built] = builtOf([`/${path}`]);
    if (built?.kind) {
      const [card] = builtCards(ctx, [built.path]);
      const kind = HOME_KIND[built.kind];
      if (card && kind) {
        const { media, tag } = homeCard(ctx, kind, built.id, i);
        // A part of the page the address names stays named.
        const href = hash && !card.href.includes("#") ? `${card.href}#${hash}` : card.href;
        return { href, eye: card.eye, title: card.title, media, tag };
      }
    }
    const route = routes.find((r) => r.path === (path ? `${path.replace(/\/$/, "")}/` : ""));
    if (!route)
      throw new ContentError(`src/content/lab/experiments/${e.slug}/page.yaml`, [
        `facts.related: ${address} is no page of the site`,
      ]);
    return {
      href: ctx.href(`${route.path}${hash ? `#${hash}` : ""}`),
      eye: SECTIONS[path.split("/")[0] ?? ""] ?? t("nav.home"),
      title: route.title,
      media: { cover: placeholder("experiment", i) },
    };
  });
