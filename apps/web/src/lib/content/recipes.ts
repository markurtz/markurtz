// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Recipes: one folder each in `src/content/lab/recipes/`, holding its page document (`page.yaml`:
 * its title, date, course and list keys, and its layout) and its Cooklang file (`recipe.cook`: the
 * cooking facts on top, then the steps). Both are checked by strict schemas like every other
 * record; the steps are read by the official Cooklang parser, pinned to one version. Weights for a
 * cup of common ingredients come from `src/content/site.yaml`'s `weights`. A mistake in any of it stops the
 * build and names the file.
 *
 * @module
 */

import { Parser } from "@cooklang/cooklang";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

import { ContentError, MEDIA_RECORDS, type Content } from "./load.ts";
import { DRAFTS_SHOWN, draftFolders } from "./drafts.ts";
import { layoutIssues, layoutOf, type PageOf } from "./pages.ts";
import { yearOf } from "@markurtz/content/dates";
import { dirOf, kindNamed } from "@markurtz/content/kinds";
import { pageSchema } from "@markurtz/content/schema";
import { problemsOf, readPage } from "@markurtz/content/short";
import { coverFile, fileKey, itemPath, parseItemPath } from "@markurtz/media-contract/records";
import type { Labels } from "./schema.ts";
import { duration, unitOf, type Amount } from "../recipe-units.ts";
import { gearIssues, type Gear } from "../toolkit.ts";

/** The recipes folder, inside the content folder: one folder per recipe. */
const RECIPES_DIR = dirOf("recipe");
/** A recipe's Cooklang file, in its folder. */
const COOK_NAME = "recipe.cook";

const text = z.string().min(1);
/** A time such as "15 minutes", "1 hour" or "1 hr 15 min", in minutes. */
const time = text.transform((v, ctx) => {
  let minutes = 0;
  const part = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi;
  for (const [, n, u] of v.matchAll(part))
    minutes += Number(n) * ((u ?? "").toLowerCase().startsWith("h") ? 60 : 1);
  // The whole of it must be amounts of time, and more than none: "15 minutes or so" and
  // "0 minutes" are refused, not read as 15 and 0.
  if (v.replace(part, "").trim() !== "" || minutes <= 0)
    ctx.addIssue({ code: "custom", message: `"${v}" isn't a time, such as "15 minutes"` });
  return minutes;
});

/** A file's YAML, read; a mistake in it is reported with the file's name. */
const yamlOf = (file: string, raw: string): unknown => {
  try {
    return parse(raw);
  } catch (error) {
    throw new ContentError(file, [(error as Error).message.split("\n")[0] ?? "not YAML"]);
  }
};

/** A string that must be one of the labels in site.yaml. */
const one = (list: readonly string[], what: string) =>
  z.string().refine((v) => list.includes(v), {
    error: (i) => `unknown ${what} label "${String(i.input)}"; add it to site.yaml's labels`,
  });

/** A recipe's page document: the shared keys, where it sits in the list, and its layout. */
const recipePage = (labels: Labels) =>
  pageSchema({
    course: one(labels.recipes.course, "recipe course"),
    /** What it's made of, such as chicken or beef: a smaller heading within its course in the list. */
    group: one(labels.recipes.group, "recipe group").optional(),
    tags: z.array(one(labels.recipes.tag, "recipe tag")).default([]),
    /** A YouTube video's id, as talks and projects give theirs. */
    video: z
      .string()
      .regex(/^[\w-]{11}$/, "a YouTube video's id is its 11 letters, numbers, - and _")
      .optional(),
    /** The gear it's made with, by its names in toolkit/page.yaml: its page links to them there. */
    gear: z.array(text).default([]),
  });

/** The facts at the top of a recipe's Cooklang file: what cooking it takes. */
/** One swap as a recipe's facts give it. */
interface SwapFact {
  /** What to use instead; empty when the swap leaves the ingredient out. */
  readonly use: string;
  readonly out?: true | undefined;
  readonly ratio: number;
  readonly amount?: number | undefined;
  readonly unit?: string | undefined;
  readonly note?: string | undefined;
}

const cookFacts = (labels: Labels) =>
  z.strictObject({
    servings: z.number().int().positive(),
    /** What it makes when it isn't servings, such as "12 cookies". */
    yield: text.optional(),
    "prep time": time.optional(),
    "cook time": time.optional(),
    cuisine: text.optional(),
    diet: z.array(one(labels.recipes.diet, "recipe diet")).default([]),
    source: z
      .strictObject({ label: text, url: z.url({ protocol: /^https?$/ }).optional() })
      .optional(),
    /** Alternatives, by the ingredient they replace. */
    swaps: z
      .record(
        text,
        z.array(
          z
            .strictObject({
              /** What to use instead. */
              use: text.optional(),
              /** `true` where the swap is to leave the ingredient out, in place of `use`. */
              out: z.literal(true).optional(),
              /** How much, against the original: 1 (the default) is the same amount. */
              ratio: z.number().positive().optional(),
              /** The swap's own amount at 1×, in place of a ratio. */
              amount: z.number().positive().optional(),
              /** The unit, when it isn't the original's. */
              unit: text.optional(),
              /** What to expect. */
              note: text.optional(),
            })
            .refine((s) => (s.use === undefined) === (s.out === true), {
              message: "a swap gives `use`, or `out: true` to leave the ingredient out, not both",
            })
            .refine((s) => s.ratio === undefined || s.amount === undefined, {
              message: "a swap gives a `ratio` or its own `amount`, not both",
            })
            .refine((s) => !s.out || (s.ratio ?? s.amount ?? s.unit) === undefined, {
              message: "a swap that leaves the ingredient out has no ratio, amount or unit",
            })
            .transform((s): SwapFact => ({
              use: s.use ?? "",
              out: s.out,
              ratio: s.ratio ?? 1,
              amount: s.amount,
              unit: s.unit,
              note: s.note,
            })),
        ),
      )
      .default({}),
    /** Grams in a cup of an ingredient, for this recipe only. */
    weights: z.record(text, z.number().positive()).default({}),
  });

/** The shared weights file: grams in a cup, by ingredient. */
const weightsSchema = z.record(text, z.number().positive());

/** One ingredient in the list. */
export interface RecipeIngredient {
  readonly name: string;
  /** Its amount, when it has a number; text such as "a pinch" goes in `words`. */
  readonly amount?: Amount | undefined;
  readonly words?: string | undefined;
  readonly optional: boolean;
  readonly note?: string | undefined;
  /** Another recipe this one uses, by its slug (`@./slug{}` in the steps); its name is that recipe's title. */
  readonly recipe?: string | undefined;
}

/** One piece of a step's words. */
export type StepPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "ingredient"; readonly index: number }
  | { readonly kind: "tool"; readonly name: string }
  | { readonly kind: "timer"; readonly amount: Amount; readonly name?: string | undefined };

/** One step, numbered through the recipe. */
export interface RecipeStep {
  readonly n: number;
  readonly parts: readonly StepPart[];
  /** The ingredients it uses, for cook mode. */
  readonly uses: readonly number[];
}

/** A named part of a recipe, or the whole recipe when it has one part. */
export interface RecipeSection {
  readonly name?: string | undefined;
  readonly steps: readonly RecipeStep[];
}

/** One recipe, ready for its page. */
export interface Recipe extends Omit<
  z.infer<ReturnType<typeof cookFacts>>,
  "prep time" | "cook time"
> {
  readonly slug: string;
  readonly title: string;
  /** The year it's from, from its page's date. */
  readonly year: number;
  readonly course: string;
  readonly group?: string | undefined;
  readonly tags: readonly string[];
  /** How large its card is in the list, as for Studio's albums. */
  readonly priority?: 1 | 2 | 3 | undefined;
  readonly video?: string | undefined;
  readonly gear: readonly string[];
  /** The pictures its page and card show first, by number or id, from its page's top. */
  readonly covers: readonly (number | string)[];
  /** Its page's layout, for the page checks. */
  readonly layout?: PageOf["layout"] | undefined;
  /** Set when its page document is a draft: no page shows it. */
  readonly draft?: true | undefined;
  readonly prep?: number | undefined;
  readonly cook?: number | undefined;
  readonly total?: number | undefined;
  readonly ingredients: readonly RecipeIngredient[];
  readonly sections: readonly RecipeSection[];
  readonly tools: readonly string[];
  readonly notes: readonly string[];
  /** The line search results and link previews use, made from the facts. */
  readonly line: string;
  /** Its photo's key, from its media record's cover; none shows a drawing. */
  readonly image?: string | undefined;
}

/** A number as the parser gives it: plain, or a fraction such as 1 1/2. */
type Num =
  | { type: "regular"; value: number }
  | { type: "fraction"; value: { whole: number; num: number; den: number } };
type Value =
  | { type: "number"; value: Num }
  | { type: "range"; value: { start: Num; end: Num } }
  | { type: "text"; value: string };

/** A parsed number's value. */
const num = (n: Num): number =>
  n.type === "regular" ? n.value : n.value.whole + n.value.num / (n.value.den || 1);
interface Quantity {
  value: Value;
  unit: string | null;
  scalable: boolean;
}

/** A parsed quantity as an amount, or its words when it has no number. */
const amountOf = (q: Quantity | null): { amount?: Amount; words?: string } => {
  if (!q) return {};
  const unit = unitOf(q.unit ?? "");
  const fixed = !q.scalable;
  if (q.value.type === "number") return { amount: { from: num(q.value.value), unit, fixed } };
  if (q.value.type === "range")
    return { amount: { from: num(q.value.value.start), to: num(q.value.value.end), unit, fixed } };
  return { words: [q.value.value, q.unit].filter(Boolean).join(" ") };
};

/** Splits a file into its facts and its steps. */
const split = (file: string, raw: string): { facts: unknown; body: string } => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new ContentError(file, ["the facts at the top need --- above and below them"]);
  return { facts: yamlOf(file, m[1] ?? "") ?? {}, body: m[2] ?? "" };
};

/** A schema's problems, one line each, for a file. */
const issuesOf = (issues: readonly z.core.$ZodIssue[], what: string): string[] =>
  issues.map((i) => `${i.path.join(".") || what}: ${i.message}`);

/** A Cooklang file's steps as read: its marked items, its parts and steps, its tools and notes. */
interface CookSteps {
  /** Each `@` item, in the order the steps first name it. */
  readonly ingredients: readonly RecipeIngredient[];
  readonly sections: readonly RecipeSection[];
  /** Each `#` item's name, once, in the order the steps first name it. */
  readonly tools: readonly string[];
  /** The lines between steps that start with `>`. */
  readonly notes: readonly string[];
  /** The `@` items that point at another file, with that file's path as written. */
  readonly links: readonly { readonly name: string; readonly components: readonly string[] }[];
}

/**
 * Reads the steps of a Cooklang file (after its facts) with the official parser: `@` items with
 * their amounts, `#` tools, `~` timers and `=` parts. Steps number through the whole file, not
 * per part. A recipe and a project's guide read their steps the same way.
 *
 * @param body The steps.
 */
export const readSteps = (body: string): CookSteps => {
  const parsed = new Parser().parse(body) as unknown as {
    recipe: {
      sections: {
        name: string | null;
        content: (
          | {
              type: "step";
              value: { items: { type: string; value?: string; index?: number }[]; number: number };
            }
          | { type: "text"; value: string }
        )[];
      }[];
      ingredients: {
        name: string;
        quantity: Quantity | null;
        note: string | null;
        modifiers: string;
        reference?: { name: string; components: string[] } | null;
      }[];
      cookware: { name: string }[];
      timers: { name: string | null; quantity: Quantity | null }[];
      inline_quantities?: Quantity[];
    };
    report?: { errors?: unknown[] } | string;
  };
  const r = parsed.recipe;
  const ingredients = r.ingredients.map((i): RecipeIngredient => ({
    name: i.name,
    ...amountOf(i.quantity),
    optional: i.modifiers.includes("?") || i.modifiers.toLowerCase().includes("opt"),
    note: i.note ?? undefined,
    recipe: i.reference?.name,
  }));
  const notes: string[] = [];
  // Steps number through the whole recipe, not per part.
  let n = 0;
  const sections = r.sections.map((s): RecipeSection => ({
    name: s.name ?? undefined,
    steps: s.content.flatMap((c): RecipeStep[] => {
      if (c.type === "text") {
        notes.push(c.value.trim());
        return [];
      }
      const parts = c.value.items.map((it): StepPart => {
        // The parser gives every marked item its index; plain words have none.
        const at = it.index ?? 0;
        if (it.type === "ingredient") return { kind: "ingredient", index: at };
        if (it.type === "cookware") return { kind: "tool", name: r.cookware[at]?.name ?? "" };
        if (it.type === "timer") {
          const tm = r.timers[at];
          const a = amountOf(tm?.quantity ?? null).amount;
          return a
            ? { kind: "timer", amount: a, name: tm?.name ?? undefined }
            : { kind: "text", text: "" };
        }
        if (it.type === "inlineQuantity") {
          // A number in the words, such as an oven's 425°F: written back as it was.
          const q = r.inline_quantities?.[at];
          const a = amountOf(q ?? null).amount;
          // A unit that is a word stands apart from its number ("30 minutes"); a sign does not.
          const unit = q?.unit ?? "";
          return {
            kind: "text",
            text: a ? `${a.from}${/^\p{L}/u.test(unit) ? " " : ""}${unit}` : "",
          };
        }
        return { kind: "text", text: it.value ?? "" };
      });
      return [
        {
          n: ++n,
          parts,
          uses: [...new Set(parts.flatMap((p) => (p.kind === "ingredient" ? [p.index] : [])))],
        },
      ];
    }),
  }));
  return {
    ingredients,
    sections,
    tools: [...new Set(r.cookware.map((c) => c.name))],
    notes,
    links: r.ingredients.flatMap((i) =>
      i.reference ? [{ name: i.name, components: i.reference.components }] : [],
    ),
  };
};

/** Amounts whose unit the site can't read, one message each. */
export const unitIssues = (ingredients: readonly RecipeIngredient[]): string[] =>
  ingredients.flatMap((i) =>
    i.amount && i.amount.unit && !/^[a-z ]+$/i.test(i.amount.unit)
      ? [`${i.name}: the unit "${i.amount.unit}" can't be read`]
      : [],
  );

/**
 * One recipe, read and checked.
 *
 * @param folder Its folder's path, for messages.
 * @param slug Its folder's name.
 * @param files The text of its page document and of its Cooklang file.
 * @param labels The labels file.
 * @param gear Toolkit's gear, to check the recipe's own list against; left out, it isn't checked.
 */
export const readRecipe = (
  folder: string,
  slug: string,
  files: { readonly page: string; readonly cook: string },
  labels: Labels,
  gear?: ReadonlyMap<string, Gear>,
): Recipe => {
  const pageFile = `${folder}/page.yaml`;
  const file = `${folder}/${COOK_NAME}`;
  const short = readPage(yamlOf(pageFile, files.page) ?? {}, kindNamed("recipe").shape);
  const page = recipePage(labels).safeParse(short.page);
  const problems = problemsOf(short, page.success ? [] : page.error.issues);
  if (problems.length > 0 || !page.success) throw new ContentError(pageFile, problems);
  const { facts, body } = split(file, files.cook);
  const checked = cookFacts(labels).safeParse(facts);
  if (!checked.success) throw new ContentError(file, issuesOf(checked.error.issues, "facts"));
  const doc = page.data;
  const f = {
    title: doc.title,
    year: yearOf(doc.date),
    course: doc.course,
    group: doc.group,
    tags: doc.tags,
    priority: doc.priority,
    video: doc.video,
    gear: doc.gear,
    covers: doc.top?.covers ?? [],
    layout: layoutOf(doc),
    ...(doc.draft && { draft: true as const }),
    ...checked.data,
  };
  const { ingredients, sections, tools, notes, links } = readSteps(body);
  const issues: string[] = [];
  for (const i of links)
    if (i.components.some((c) => c !== "."))
      issues.push(`${i.name}: link another recipe as @./<slug>{}, from this folder`);
  const names = new Set(ingredients.map((i) => i.name));
  for (const from of Object.keys(f.swaps))
    if (!names.has(from)) issues.push(`swaps: "${from}" isn't an ingredient in the steps`);
  issues.push(...unitIssues(ingredients));
  // A draft is still being written: the dev site shows it before its steps name anything.
  if (ingredients.length === 0 && !doc.draft)
    issues.push("the steps mark no ingredients; mark each with @");
  if (issues.length > 0) throw new ContentError(file, issues);
  if (gear) {
    const wrong = gearIssues(gear, f.gear);
    if (wrong.length > 0) throw new ContentError(pageFile, wrong);
  }
  const prep = f["prep time"];
  const cook = f["cook time"];
  const total = prep !== undefined || cook !== undefined ? (prep ?? 0) + (cook ?? 0) : undefined;
  const { "prep time": _p, "cook time": _c, ...rest } = f;
  return {
    ...rest,
    slug,
    prep,
    cook,
    total,
    ingredients,
    sections,
    tools,
    notes,
    line: `${f.title}. ${f.yield ? `Makes ${f.yield.charAt(0).toLowerCase()}${f.yield.slice(1)}` : `Serves ${f.servings}`}${total ? `, ready in ${duration(total)}` : ""}.`,
  };
};

/**
 * Names each ingredient that is another recipe by that recipe's title, and its swaps with it.
 * A link to a recipe that doesn't exist stops the build.
 *
 * @param list Every recipe.
 * @param fileOf A recipe's file, for the error.
 * @param drafts The slugs of draft recipes a build leaves out: a use of one is a plain ingredient,
 *   named by its slug's words.
 */
export const linkRecipes = (
  list: Recipe[],
  fileOf: (slug: string) => string,
  drafts: ReadonlySet<string> = new Set(),
): Recipe[] => {
  const titles = new Map(list.map((r) => [r.slug, r.title]));
  return list.map((r) => {
    if (!r.ingredients.some((i) => i.recipe)) return r;
    const missing = r.ingredients.flatMap((i) =>
      i.recipe && !titles.has(i.recipe) && !drafts.has(i.recipe)
        ? [`@./${i.recipe}: there's no recipe "${i.recipe}"`]
        : [],
    );
    if (missing.length > 0) throw new ContentError(fileOf(r.slug), missing);
    const renamed = new Map<string, string>();
    const ingredients = r.ingredients.map((i) => {
      if (i.recipe && drafts.has(i.recipe)) {
        const name = i.recipe.replaceAll("-", " ");
        renamed.set(i.name, name);
        return { ...i, name, recipe: undefined };
      }
      const title = i.recipe && titles.get(i.recipe);
      if (!title) return i;
      renamed.set(i.name, title);
      return { ...i, name: title };
    });
    const swaps = Object.fromEntries(
      Object.entries(r.swaps).map(([from, uses]) => [renamed.get(from) ?? from, uses]),
    );
    return { ...r, ingredients, swaps };
  });
};

/**
 * The slugs of the draft recipes a build leaves out: none on the dev site, which shows them.
 *
 * @param root The content folder.
 * @param showDrafts Whether drafts are shown.
 */
export const draftRecipes = (
  root: string,
  showDrafts: boolean = DRAFTS_SHOWN,
): ReadonlySet<string> =>
  new Set(
    showDrafts
      ? []
      : [...draftFolders(root)]
          .filter((f) => f.startsWith(`${RECIPES_DIR}/`))
          .map((f) => f.slice(RECIPES_DIR.length + 1)),
  );

/**
 * Every recipe, newest first within its course, in the courses' order.
 *
 * @param root The content folder.
 * @param labels The labels file.
 * @param gear Toolkit's gear, to check each recipe's list against.
 * @param more Other folders of recipe files read with them, such as the tests' samples.
 * @param showDrafts Whether drafts are read: on the dev site. A build reads none, so a draft's
 *   unfinished files never stop it, and a recipe that uses one names it as a plain ingredient.
 */
export const readRecipes = (
  root: string,
  labels: Labels,
  gear?: ReadonlyMap<string, Gear>,
  more: readonly string[] = [],
  showDrafts: boolean = DRAFTS_SHOWN,
): Recipe[] => {
  const drafts = draftRecipes(root, showDrafts);
  const list = [join(root, RECIPES_DIR), ...more].flatMap((dir) =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter(
            (d) =>
              d.isDirectory() &&
              !/^[._]/.test(d.name) &&
              !(dir === join(root, RECIPES_DIR) && drafts.has(d.name)),
          )
          .flatMap((d) => {
            const folder = join(dir, d.name);
            const [page, cook] = ["page.yaml", COOK_NAME].map((name) => join(folder, name));
            const has = [page, cook].map((file) => existsSync(file as string));
            // A stray folder with neither file is no recipe; one with only one of them is a mistake.
            if (!has[0] && !has[1]) return [];
            if (!has[0] || !has[1])
              throw new ContentError(folder, [
                `a recipe needs both page.yaml and ${COOK_NAME}: ${has[0] ? COOK_NAME : "page.yaml"} is missing`,
              ]);
            return [
              readRecipe(
                folder,
                d.name,
                {
                  page: readFileSync(page as string, "utf8"),
                  cook: readFileSync(cook as string, "utf8"),
                },
                labels,
                gear,
              ),
            ];
          })
      : [],
  );
  const course = (r: Recipe): number => labels.recipes.course.indexOf(r.course);
  return linkRecipes(list, (slug) => join(root, RECIPES_DIR, slug, COOK_NAME), drafts).toSorted(
    (a, b) => course(a) - course(b) || b.year - a.year || a.title.localeCompare(b.title),
  );
};

/**
 * Grams in a cup, by ingredient, from the shared file.
 *
 * @param root The content folder.
 */
export const readWeights = (root: string): Record<string, number> => {
  const file = join(root, "site.yaml");
  if (!existsSync(file)) return {};
  const site = (yamlOf(file, readFileSync(file, "utf8")) ?? {}) as { weights?: unknown };
  const checked = weightsSchema.safeParse(site.weights ?? {});
  if (!checked.success)
    throw new ContentError(
      `${root}/site.yaml`,
      checked.error.issues.map((i) => `weights.${i.path.join(".")}: ${i.message}`),
    );
  return checked.data;
};

/**
 * The recipes with their photos: each one's cover from its media record
 * (`src/content/lab/recipes/<slug>/media.yaml`), the first of its page's covers that the record
 * shows. A draft, in its media record or its page document, leaves its recipe out.
 *
 * @param list The recipes.
 * @param content The live records, and the page paths of the draft ones.
 * @param showDrafts Whether drafts are shown: on the dev site.
 * @param left The slugs of the draft recipes the build left out, which are no strays.
 * @throws When a recipe record names no recipe.
 */
export const withPhotos = (
  list: readonly Recipe[],
  content: Pick<Content, "records" | "drafts">,
  showDrafts: boolean = DRAFTS_SHOWN,
  left: ReadonlySet<string> = new Set(),
): Recipe[] => {
  // The dev site shows a draft recipe; a build leaves it out.
  const hides = (r: Recipe): boolean => Boolean(r.draft) && !showDrafts;
  const slugs = new Set(list.map((r) => r.slug));
  const stray = [...content.records.keys(), ...content.drafts].filter((path) => {
    const at = parseItemPath(path);
    return at?.kind === "recipe" && !slugs.has(at.slug) && !left.has(at.slug);
  });
  if (stray.length)
    throw new ContentError(
      MEDIA_RECORDS,
      stray.map(
        (path) => `${path}/media.yaml: no recipe "${path.slice(path.lastIndexOf("/") + 1)}"`,
      ),
    );
  // A draft's record isn't among those given, and its page doesn't show.
  const pages = list.flatMap((r) => {
    const path = itemPath("recipe", r.slug);
    return r.layout && !hides(r) && !content.drafts.has(path) ? [{ path, layout: r.layout }] : [];
  });
  const issues = layoutIssues(pages, new Map(content.records));
  if (issues.length) throw new ContentError(MEDIA_RECORDS, issues);
  const out: Recipe[] = [];
  for (const r of list) {
    const path = itemPath("recipe", r.slug);
    if (hides(r) || content.drafts.has(path)) continue;
    const record = content.records.get(path);
    const cover = record && coverFile(record, r.covers);
    out.push(cover ? { ...r, image: fileKey(path, cover.n) } : r);
  }
  // A recipe that uses one left out still names it, but no longer links to its page.
  const shown = new Set(out.map((r) => r.slug));
  return out.map((r) =>
    r.ingredients.every((i) => !i.recipe || shown.has(i.recipe))
      ? r
      : Object.assign({}, r, {
          ingredients: r.ingredients.map((i) =>
            i.recipe && !shown.has(i.recipe) ? Object.assign({}, i, { recipe: undefined }) : i,
          ),
        }),
  );
};
