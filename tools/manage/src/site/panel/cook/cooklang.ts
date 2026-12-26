// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Cooklang as the recipe editor needs it: the text cut into the parts it colors (the facts at the
 * top, ingredients, cookware, timers, notes and comments), the ingredients the metric switch
 * can't weigh, and a recipe pasted from notes or a web page turned into Cooklang to tidy.
 *
 * Plain functions: they run in the browser as the recipe is typed.
 *
 * @module
 */

/** What a part of the text is. */
export type Part = "plain" | "facts" | "ingredient" | "cookware" | "timer" | "note" | "comment";

/** One part of the text, in order: the parts put together are the text. */
export interface Token {
  readonly part: Part;
  readonly text: string;
}

/** An ingredient, cookware or timer: `@name{amount%unit}`, a one-word `@salt`, or `~{5%minutes}`. */
const MARK =
  /([@#~])(?:\?)?(?:\.\/)?((?:[^\s@#~{}]+(?: [^\s@#~{}]+)*)?)\{([^}\n]*)\}|([@#])(?:\?)?([^\s@#~{}.,;:!()]+)/g;

/** Cuts one line, outside the facts, into its parts. */
const lineTokens = (line: string): Token[] => {
  if (line.startsWith(">")) return [{ part: "note", text: line }];
  const out: Token[] = [];
  const comment = line.indexOf("--");
  const body = comment < 0 ? line : line.slice(0, comment);
  let at = 0;
  for (const m of body.matchAll(MARK)) {
    if (m.index > at) out.push({ part: "plain", text: body.slice(at, m.index) });
    const sign = m[1] ?? m[4];
    out.push({
      part: sign === "@" ? "ingredient" : sign === "#" ? "cookware" : "timer",
      text: m[0],
    });
    at = m.index + m[0].length;
  }
  if (at < body.length) out.push({ part: "plain", text: body.slice(at) });
  if (comment >= 0) out.push({ part: "comment", text: line.slice(comment) });
  return out;
};

/** The text cut into the parts the editor colors. */
export const tokens = (text: string): Token[] => {
  const lines = text.split("\n");
  const out: Token[] = [];
  let i = 0;
  // The facts between the first two --- lines.
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      out.push({ part: "facts", text: `${lines.slice(0, end + 1).join("\n")}` });
      i = end + 1;
      if (i < lines.length) out.push({ part: "plain", text: "\n" });
    }
  }
  for (; i < lines.length; i++) {
    out.push(...lineTokens(lines[i] as string));
    if (i < lines.length - 1) out.push({ part: "plain", text: "\n" });
  }
  return out;
};

/** One ingredient with an amount, as the recipe writes it. */
export interface Ingredient {
  readonly name: string;
  readonly amount: string;
  readonly unit: string;
}

/** Every use of an ingredient the recipe gives an amount, in order. */
const uses = (text: string): Ingredient[] =>
  tokens(text).flatMap((t) => {
    const m =
      t.part === "ingredient" ? /^@\??(?:\.\/)?(.+?)\{([^%}]*)%?([^}]*)\}$/.exec(t.text) : null;
    return m
      ? [
          {
            name: (m[1] as string).trim(),
            amount: (m[2] as string).trim(),
            unit: (m[3] as string).trim(),
          },
        ]
      : [];
  });

/** The ingredients the recipe gives an amount and a unit, in order, each once. */
export const ingredients = (text: string): Ingredient[] => {
  const found = new Map<string, Ingredient>();
  for (const i of uses(text)) if (!found.has(i.name)) found.set(i.name, i);
  return [...found.values()];
};

/** A weight's key as it is looked up: an ingredient's name in lower case, whatever wrote it. */
export const weightKey = (name: string): string => name.trim().toLowerCase();

/** A key of the facts as YAML may quote it: `"rolls, warm"` or `'rolls'` gives the words inside. */
const unquoted = (key: string): string => {
  const quote = key[0];
  if (key.length < 2 || (quote !== '"' && quote !== "'") || !key.endsWith(quote)) return key;
  const inside = key.slice(1, -1);
  return quote === '"' ? inside.replace(/\\(["\\])/g, "$1") : inside.replace(/''/g, "'");
};

/**
 * The grams in a cup the recipe gives itself, in its facts' `weights`, by {@link weightKey}. A
 * blank line or a comment among them is passed over; the list ends at the next fact.
 */
export const ownWeights = (text: string): Readonly<Record<string, number>> => {
  const facts = tokens(text).find((t) => t.part === "facts")?.text ?? "";
  const out: Record<string, number> = {};
  const lines = facts.split("\n");
  const start = lines.findIndex((l) => /^weights:\s*(?:#.*)?$/.test(l));
  if (start < 0) return out;
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const m = /^\s+("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:]+?)\s*:\s*([\d.]+)\s*(?:#.*)?$/.exec(line);
    if (!m) break;
    out[weightKey(unquoted(m[1] as string))] = Number(m[2]);
  }
  return out;
};

/** Units the metric switch measures a cup in: without grams for it, it shows milliliters. */
const CUPS = new Set(["cup", "cups", "c"]);

/** A table of weights by {@link weightKey}, however its keys are written. */
const byKey = (table: Readonly<Record<string, number>>): ReadonlyMap<string, number> =>
  new Map(Object.entries(table).map(([name, grams]) => [weightKey(name), grams]));

/**
 * The ingredients measured in cups that the metric switch can't weigh: neither the recipe nor
 * site.yaml's weights give their grams in a cup, so they show in milliliters. Every use of an
 * ingredient counts, not only its first, and a name's case doesn't.
 */
export const unweighed = (text: string, shared: Readonly<Record<string, number>>): Ingredient[] => {
  const own = ownWeights(text);
  const table = byKey(shared);
  const found = new Map<string, Ingredient>();
  for (const i of uses(text)) {
    const key = weightKey(i.name);
    if (!CUPS.has(i.unit.toLowerCase()) || found.has(key)) continue;
    if (own[key] === undefined && !table.has(key)) found.set(key, i);
  }
  return [...found.values()];
};

/** Units a pasted ingredient line may start with, as Cooklang writes them. */
const UNITS: Readonly<Record<string, string>> = {
  cup: "cups",
  cups: "cups",
  c: "cups",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tbsp: "tbsp",
  tbs: "tbsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tsp: "tsp",
  ounce: "oz",
  ounces: "oz",
  oz: "oz",
  pound: "lb",
  pounds: "lb",
  lb: "lb",
  lbs: "lb",
  gram: "g",
  grams: "g",
  g: "g",
  kg: "kg",
  ml: "ml",
  l: "l",
  clove: "cloves",
  cloves: "cloves",
  can: "cans",
  cans: "cans",
  pinch: "pinch",
  stick: "sticks",
  sticks: "sticks",
};

/** Fractions written as one character, as numbers Cooklang reads. */
const VULGAR: Readonly<Record<string, string>> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅛": "1/8",
};

/** One pasted ingredient line read: its amount, unit, name and any note after a comma. */
const readIngredient = (
  raw: string,
): { name: string; amount: string; unit: string; note: string } => {
  let line = raw
    .replace(/^[\s*•·\-–]+|^\d+[.)]\s+/, "")
    .replace(/[½⅓⅔¼¾⅛]/g, (c) => ` ${VULGAR[c] ?? c}`)
    .trim();
  const amount = /^(\d+(?:[./]\d+)?(?:\s+\d+\/\d+)?(?:\s*(?:-|–|to)\s*\d+(?:[./]\d+)?)?)\s*/.exec(
    line,
  );
  let qty = "";
  if (amount) {
    const [whole, part] = (amount[1] as string).split(/\s+(?=\d+\/)/);
    qty = part
      ? `${Number(whole) + evalFraction(part)}`
      : (amount[1] as string).replace(/\s*(?:–|to)\s*/, "-");
    line = line.slice(amount[0].length);
  }
  const unitWord = /^([A-Za-z]+)\.?(?:\s+|$)/.exec(line);
  let unit = "";
  if (unitWord && UNITS[(unitWord[1] as string).toLowerCase()]) {
    unit = UNITS[(unitWord[1] as string).toLowerCase()] as string;
    line = line.slice(unitWord[0].length);
  }
  line = line.replace(/^of\s+/, "");
  const [name = "", ...rest] = line.split(/,\s*|\s+\(/);
  return {
    name: name.replace(/[()]/g, "").trim().toLowerCase(),
    amount: qty,
    unit,
    note: rest.join(", ").replace(/\)$/, "").trim(),
  };
};

/** A fraction's value: 1/2 is 0.5. */
const evalFraction = (f: string): number => {
  const [a, b] = f.split("/").map(Number);
  return b ? (a as number) / b : (a as number);
};

/** An ingredient as Cooklang writes it. */
const asCook = (i: { name: string; amount: string; unit: string; note: string }): string => {
  const inside = i.amount ? (i.unit ? `${i.amount}%${i.unit}` : i.amount) : "";
  return `@${i.name}{${inside}}${i.note ? `(${i.note})` : ""}`;
};

/** A letter or a digit: a name next to one is part of a longer word ("salt" in "unsalted"). */
const WORD = /[\p{L}\p{N}]/u;

/**
 * Where a step first names an ingredient as a word of its own, outside the marks already in it,
 * or -1: "oil" is not in "boil", nor "salt" in "unsalted".
 */
const plainAt = (step: string, name: string): number => {
  const lower = step.toLowerCase();
  const marks = [...step.matchAll(MARK)].map((m) => [m.index, m.index + m[0].length] as const);
  for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + 1)) {
    const before = lower[at - 1];
    const after = lower[at + name.length];
    if (before !== undefined && WORD.test(before)) continue;
    if (after !== undefined && WORD.test(after)) continue;
    if (!marks.some(([from, to]) => at >= from && at < to)) return at;
  }
  return -1;
};

/** Headings a pasted recipe's parts start with. */
const INGREDIENTS = /^\s*(?:#+\s*)?ingredients\s*:?\s*$/i;
const STEPS = /^\s*(?:#+\s*)?(?:instructions|directions|method|steps|preparation)\s*:?\s*$/i;
const SERVES = /(?:serves|servings|yield|makes)\s*:?\s*(\d+)/i;
/** A line that is nothing but how much the recipe makes: "Serves 4", "Makes 12 muffins". */
const SERVES_LINE = /^(?:serves|servings|yields?|makes)\s*:?\s*\d+(?:\s+[\p{L}-]+){0,2}\.?$/iu;

/**
 * A recipe pasted from notes or a web page, as Cooklang to tidy: its servings as a fact, then each
 * step with its ingredients marked where the step names them. Ingredients no step names are given
 * in a first step, so none is lost.
 *
 * @param pasted The recipe as copied: an Ingredients list and steps, with or without headings.
 */
export const importRecipe = (pasted: string): string => {
  const lines = pasted.replace(/\r\n?/g, "\n").split("\n");
  const serves = SERVES.exec(pasted)?.[1];
  // With headings, what comes before them is the recipe's name and the like, not a step.
  const headed = lines.some((l) => INGREDIENTS.test(l) || STEPS.test(l));
  let part: "start" | "ingredients" | "steps" = "start";
  const found: ReturnType<typeof readIngredient>[] = [];
  const steps: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (INGREDIENTS.test(line)) part = "ingredients";
    else if (STEPS.test(line)) part = "steps";
    else if (!line || SERVES_LINE.test(line)) continue;
    else if (part === "ingredients") found.push(readIngredient(line));
    else if (part === "steps") steps.push(line.replace(/^(?:step\s*)?\d+[.):]\s*/i, ""));
    else if (headed) continue;
    // With no headings: a line that starts with an amount is an ingredient, any other a step.
    else if (/^[\s*•·\-–]*(?:\d|[½⅓⅔¼¾⅛])/.test(line) && !/^\d+[.)]\s+[A-Z]/.test(line))
      found.push(readIngredient(line));
    else steps.push(line.replace(/^\d+[.)]\s*/, ""));
  }
  const used = new Set<number>();
  // The longest names first, so "olive oil" is marked whole before "oil" can take its last word.
  const longest = found
    .map((ing, n) => ({ ing, n }))
    .toSorted((a, b) => b.ing.name.length - a.ing.name.length || a.n - b.n);
  const marked = steps.map((step) => {
    let out = step;
    for (const { ing, n } of longest) {
      if (used.has(n) || !ing.name) continue;
      const at = plainAt(out, ing.name);
      if (at < 0) continue;
      used.add(n);
      out = `${out.slice(0, at)}${asCook(ing)}${out.slice(at + ing.name.length)}`;
    }
    return out;
  });
  const rest = found.filter((ing, n) => !used.has(n) && ing.name);
  const first = rest.length ? [`Gather ${rest.map(asCook).join(", ")}.`] : [];
  const facts = serves ? `---\nservings: ${serves}\n---\n\n` : "";
  return `${facts}${[...first, ...marked].join("\n\n")}\n`;
};

/** A recipe's facts at the top, between `---` lines, and the rest. */
const FACTS = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u;

/**
 * An imported recipe in place of one there: the facts at the top of the one there stay, and any
 * fact the import found (its servings) is added only where they have none.
 */
export const keepFacts = (there: string, imported: string): string => {
  const kept = FACTS.exec(there);
  if (!kept) return imported;
  const found = FACTS.exec(imported);
  const body = found ? imported.slice(found[0].length).replace(/^\s*\n/u, "") : imported;
  const facts = kept[1] ?? "";
  // A key is matched as written, whatever it holds ("yield (a"), never read as a pattern.
  const keys = new Set(facts.split("\n").map((l) => /^([^:#\s][^:]*):/u.exec(l)?.[1]));
  const extra = (found?.[1] ?? "").split("\n").filter((l) => {
    const key = /^([^:#\s][^:]*):/u.exec(l)?.[1];
    return key !== undefined && !keys.has(key);
  });
  return `---\n${[facts, ...extra].filter(Boolean).join("\n")}\n---\n\n${body}`;
};

/** An ingredient's name, as a mark writes it: `@flour{2%cups}` or `@salt` gives flour, salt. */
const nameOf = (mark: string): string =>
  mark
    .replace(/^@\??(?:\.\/)?/, "")
    .replace(/\{[^}]*\}$/, "")
    .trim()
    .toLowerCase();

/**
 * How much a recipe holds, as its page will count it: its ingredients, each once, and its steps,
 * each a run of lines with words in it (not a tip, a section's heading or its facts).
 */
export const countsOf = (
  text: string,
): { readonly ingredients: number; readonly steps: number } => {
  const names = new Set(
    tokens(text)
      .filter((t) => t.part === "ingredient")
      .map((t) => nameOf(t.text)),
  );
  const lines = text.split("\n");
  const start = lines[0] === "---" ? lines.indexOf("---", 1) + 1 : 0;
  let steps = 0;
  let inStep = false;
  for (const line of lines.slice(start)) {
    const words = line.replace(/--.*$/, "").trim();
    const step = words !== "" && !words.startsWith(">") && !/^=+/.test(words);
    if (step && !inStep) steps++;
    inStep = step;
  }
  return { ingredients: names.size, steps };
};
