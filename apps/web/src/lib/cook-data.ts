// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A recipe, or a project's guide, as the dock carries it: what src/scripts/cook.ts needs to show its
 * steps, scale its amounts and add up its shopping list on any page. A recipe's page (or a
 * project's Guide) writes it into the page; Cook (or Build) keeps it in the browser, so the dock
 * still has it on the recipes list or another recipe.
 *
 * @module
 */

import type { Amount } from "./recipe-units";
import type { Guide, Recipe } from "./content";

/** A swap a recipe offers for one ingredient. */
export interface Swap {
  /** What to use instead; empty when the swap leaves the ingredient out. */
  readonly use: string;
  /** How much, against the original: 1 is the same amount. */
  readonly ratio: number;
  /** The swap's own amount at 1×, in place of a share of the original's. */
  readonly amount?: number | undefined;
  readonly unit?: string | undefined;
  readonly note?: string | undefined;
  /** The swap leaves the ingredient out: no amount, and nothing to shop for. */
  readonly out?: boolean | undefined;
}

/** One ingredient as the dock carries it. */
export interface CookIngredient {
  readonly name: string;
  readonly amount?: Amount | undefined;
  readonly words?: string | undefined;
}

/** One piece of a step, as on the recipe's page. */
export type CookPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "ingredient"; readonly index: number }
  | { readonly kind: "tool"; readonly name: string }
  | { readonly kind: "timer"; readonly amount: Amount };

/** A tool a guide's step names, with its place on Toolkit's page. */
interface CookTool {
  readonly name: string;
  /** From the site's root (`toolkit/?for=…#id`): the dock shows it on pages at any depth. */
  readonly href?: string | undefined;
}

/** A guide step's photo, as the dock shows it. */
interface CookPhoto {
  readonly src: string;
  readonly srcset?: string | undefined;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

/** One step as the dock carries it. */
interface CookStep {
  readonly n: number;
  readonly parts: readonly CookPart[];
  readonly uses: readonly number[];
  /** A guide step's photo. */
  readonly photo?: CookPhoto | undefined;
  /** The tools a guide step names, each once. */
  readonly tools?: readonly CookTool[] | undefined;
}

/**
 * One recipe, or one project's guide, as the dock carries it. A guide is built rather than cooked:
 * its materials are its ingredients, and each step can show a photo, its tools and a checklist.
 */
export interface CookRecipe {
  /** A recipe's slug; a guide's is its project's page path, such as `lab/projects/bench`. */
  readonly slug: string;
  readonly title: string;
  /** `guide` for a project's guide; left out, a recipe. */
  readonly kind?: "guide" | undefined;
  /** Grams in a cup, by ingredient (and by each swap's ingredient). */
  readonly weights: Readonly<Record<string, number>>;
  /** Each ingredient's swaps, by its number. */
  readonly swaps: readonly (readonly Swap[])[];
  readonly ingredients: readonly CookIngredient[];
  readonly steps: readonly CookStep[];
}

/** An ingredient's name as a weight table is read: any case, no spaces around it. */
const plain = (name: string): string => name.trim().toLowerCase();

/** A weight table by plain name, so "Flour" in a step finds a weight saved as "flour". */
const byPlain = (table: Readonly<Record<string, number>>): Map<string, number> =>
  new Map(Object.entries(table).map(([name, grams]) => [plain(name), grams]));

/**
 * The dock's copy of a recipe.
 *
 * @param shared Grams in a cup from the shared table, used where the recipe has none of its own.
 */
export const cookRecipe = (r: Recipe, shared: Readonly<Record<string, number>>): CookRecipe => {
  const swaps = r.ingredients.map((i) => r.swaps[i.name] ?? []);
  const names = [
    ...r.ingredients.map((i) => i.name),
    ...swaps.flat().flatMap((sw) => (sw.out ? [] : [sw.use])),
  ];
  const own = byPlain(r.weights);
  const all = byPlain(shared);
  return {
    slug: r.slug,
    title: r.title,
    weights: Object.fromEntries(
      names.flatMap((n) => {
        const g = own.get(plain(n)) ?? all.get(plain(n));
        return g ? [[n, g]] : [];
      }),
    ),
    swaps: swaps.map((list) =>
      list.map((sw) => ({
        use: sw.use,
        ratio: sw.ratio,
        amount: sw.amount,
        unit: sw.unit,
        note: sw.note,
        out: sw.out || undefined,
      })),
    ),
    ingredients: r.ingredients.map((i) => ({ name: i.name, amount: i.amount, words: i.words })),
    steps: r.sections.flatMap((sec) =>
      sec.steps.map((st) => ({
        n: st.n,
        uses: st.uses,
        parts: st.parts.map((p) => (p.kind === "timer" ? { kind: p.kind, amount: p.amount } : p)),
      })),
    ),
  };
};

/**
 * The dock's copy of a project's guide: its materials as ingredients (no swaps, no cup weights),
 * and each step with its photo and its tools.
 *
 * @param slug The project's slug.
 * @param title The project's title.
 * @param g Its guide.
 * @param photo A step's photo, by the step's number, if it has one.
 * @param tool A tool's link on Toolkit's page, by its name, if Toolkit shows it.
 */
export const guideCook = (
  slug: string,
  title: string,
  g: Guide,
  photo: (n: number) => CookPhoto | undefined,
  tool: (name: string) => string | undefined,
): CookRecipe => ({
  slug: `lab/projects/${slug}`,
  title,
  kind: "guide",
  weights: {},
  swaps: g.materials.map(() => []),
  ingredients: g.materials.map((i) => ({ name: i.name, amount: i.amount, words: i.words })),
  steps: g.sections.flatMap((sec) =>
    sec.steps.map((st) => {
      const names = [...new Set(st.parts.flatMap((p) => (p.kind === "tool" ? [p.name] : [])))];
      const shot = photo(st.n);
      return {
        n: st.n,
        uses: st.uses,
        parts: st.parts.map((p) => (p.kind === "timer" ? { kind: p.kind, amount: p.amount } : p)),
        ...(shot && { photo: shot }),
        ...(names.length > 0 && { tools: names.map((name) => ({ name, href: tool(name) })) }),
      };
    }),
  ),
});
