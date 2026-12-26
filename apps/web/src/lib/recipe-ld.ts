// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe's structured data for search engines: schema.org Recipe as JSON-LD. Only a recipe with a
 * photo carries it, since recipe results need an image. No rating, since the site has no reviews.
 *
 * @module
 */

import { absolute } from "./config";
import type { Recipe } from "./content";
import type { PageContext } from "./html";
import { amountText, isoDuration } from "./recipe-units";
import { unmark } from "./held";
import { ytThumb } from "./youtube";
import { siteConfig } from "../site.config";
import { entryPath } from "./entries";

/**
 * The Recipe block.
 *
 * @param r The recipe.
 * @param ctx The page, for the photo's address.
 * @param photo The photo's key.
 */
export const recipeLd = (r: Recipe, ctx: PageContext, photo: string): Record<string, unknown> => {
  const steps = (s: Recipe["sections"][number]) =>
    s.steps.map((st) => ({
      "@type": "HowToStep",
      text: unmark(
        st.parts
          .map((p) =>
            p.kind === "text"
              ? p.text
              : p.kind === "tool"
                ? p.name
                : p.kind === "timer"
                  ? amountText(p.amount)
                  : (r.ingredients[p.index]?.name ?? ""),
          )
          .join(""),
      ).trim(),
    }));
  const named = r.sections.some((s) => s.name);
  return {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: unmark(r.title),
    description: unmark(r.line),
    image: [new URL(ctx.src(photo), absolute(entryPath.recipe(r.slug))).href],
    author: { "@type": "Person", name: siteConfig.name },
    datePublished: String(r.year),
    ...(r.prep !== undefined ? { prepTime: isoDuration(r.prep) } : {}),
    ...(r.cook !== undefined ? { cookTime: isoDuration(r.cook) } : {}),
    ...(r.total !== undefined ? { totalTime: isoDuration(r.total) } : {}),
    recipeYield: r.yield ?? String(r.servings),
    recipeCategory: r.course,
    ...(r.cuisine ? { recipeCuisine: r.cuisine } : {}),
    ...(r.tags.length > 0 ? { keywords: r.tags.join(", ") } : {}),
    recipeIngredient: r.ingredients.map((i) =>
      unmark(
        [i.amount ? amountText(i.amount) : i.words, i.name, i.note && `, ${i.note}`]
          .filter(Boolean)
          .join(" ")
          .replace(" ,", ","),
      ),
    ),
    recipeInstructions: named
      ? r.sections.map((s) => ({
          "@type": "HowToSection",
          name: unmark(s.name ?? r.title),
          itemListElement: steps(s),
        }))
      : r.sections.flatMap(steps),
    ...(r.tools.length > 0
      ? { tool: r.tools.map((name) => ({ "@type": "HowToTool", name })) }
      : {}),
    ...(r.video
      ? {
          video: {
            "@type": "VideoObject",
            name: unmark(r.title),
            description: unmark(r.line),
            thumbnailUrl: ytThumb(`yt-${r.video}`),
            embedUrl: `https://www.youtube-nocookie.com/embed/${r.video}`,
          },
        }
      : {}),
    ...(r.source ? { isBasedOn: r.source.url ?? r.source.label } : {}),
  };
};
