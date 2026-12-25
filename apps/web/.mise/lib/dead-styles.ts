// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The dead-style check: after the build, every class and every `[data-…]` attribute in a selector
 * of `apps/web/src/styles` must match something: one in the built pages or scripts, or one the
 * source can render (a component's markup shows a class even when no content uses it yet, such as
 * the photo timeline before an album has two photos). `web:build` runs it:
 * `node .mise/lib/dead-styles.ts [dist]`, from apps/web/.
 *
 * Only the places code names a class count as a use of one: a `class` or `class:list` value, a
 * `className`, a `classList` call, a selector (a string given to `querySelector`, `closest` or
 * `matches`, or one whose part starts with a dot) and markup in a string that has a `class="…"`.
 * Any other string is no use, so a class named like an ordinary word (`.note`, `.open`) is not
 * vouched for by `dataset["open"]` or `type === "note"`; nor is it by a comment, a page's prose,
 * the site's wording (src/i18n/), its content (src/content/), a test or a variable's name. A data
 * attribute is named by any string that holds it.
 *
 * A class made from a template (`dot--${language}`, `r-${ratio}`) is checked like any other: each
 * value the template makes has to be shown by the build, or be one `TEMPLATED` lists for its
 * family; the template's prefix alone vouches for nothing.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The stylesheets. */
const STYLES = "src/styles";
/** The font faces hold no selectors worth checking. */
const SKIP = new Set(["fonts.css"]);

/**
 * Classes nothing in the build can show, and why each is kept. Keep this list short: a class here
 * is one the check can't vouch for.
 */
export const ALLOWED: Readonly<Record<string, string>> = {};

/**
 * The classes a template makes whose values the build can't be asked to show one by one: a number
 * from a photo's shape, or a word from a fixed list. Each family names the values its template
 * can make and where it is made; a class in the family with any other value is checked like the
 * rest.
 */
export const TEMPLATED: readonly {
  readonly prefix: string;
  readonly values: RegExp;
  readonly from: string;
}[] = [
  { prefix: "r-", values: /^\d{1,2}$/, from: "a photo's shape in grid rows (src/lib/ratio.ts)" },
  { prefix: "pg-", values: /^[1-9]$/, from: "a tile's width in columns (src/lib/ratio.ts)" },
  { prefix: "smap-r--", values: /^[1-3]$/, from: "a region's shade on the map (StudioMap.astro)" },
  {
    prefix: "cg-blk--",
    values: /^(?:note|text|place)$/,
    from: "a block's type (scripts/clients/grid.ts)",
  },
  {
    prefix: "dot--",
    values: /^(?:python|rust|java|csharp|php|typescript|vbnet)$/,
    from: "a project's language, one of site.yaml's (RepoCard.astro)",
  },
  {
    prefix: "status--",
    values: /^(?:active|in-progress|archived|retired)$/,
    from: "a project's status, one of site.yaml's (RepoCard.astro)",
  },
  { prefix: "hdr-", values: /^(?:full|soft)$/, from: "a photo's HDR headroom (Img.astro)" },
  { prefix: "ltile--", values: /^(?:md|lg)$/, from: "a logo tile's size (LogoTile.astro)" },
  {
    prefix: "view--",
    values: /^grid$/,
    from: "a list's view when none is given (ListTemplate.astro)",
  },
];

/** Whether a class is one a listed template makes. */
const templated = (name: string): boolean =>
  TEMPLATED.some((t) => name.startsWith(t.prefix) && t.values.test(name.slice(t.prefix.length)));

/** Where the source that renders classes lives, from the site's folder (web:build runs in apps/web/). */
const SOURCE_DIRS = ["src", "../../packages"];
/** Source files that can hold a class name (stylesheets don't count: they're what's checked). */
const SOURCE_FILE = /\.(astro|[cm]?[jt]sx?)$/;
/**
 * Source that holds words for people, or code that never ships: installed packages, the site's
 * wording and content, and the packages' tests. A class named only there is shown by nothing.
 */
const NOT_SOURCE = /(?:^|\/)(?:node_modules\/|src\/(?:i18n|content)\/|packages\/[^/]+\/tests\/)/;

/** A stylesheet's selectors: each rule's prelude, nested rules too, with where it starts. */
const preludes = (css: string): { text: string; at: number }[] => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const found: { text: string; at: number }[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      // A string, as in [href$=".pdf"] or content: "}": nothing in it ends a prelude.
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      i = j;
    } else if (c === "{") {
      const prelude = text.slice(start, i);
      // An at-rule's prelude holds no selector; a rule nested in another's declarations does.
      if (!prelude.trim().startsWith("@")) found.push({ text: prelude, at: start });
      start = i + 1;
    } else if (c === "}" || c === ";") {
      // A declaration, or a statement at-rule such as @import, ends a prelude.
      start = i + 1;
    }
  }
  return found;
};

/** The 1-based line of an index in a text. */
const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/** A selector with its strings blanked, so a dot or a bracket inside one is not read. */
const noStrings = (selector: string): string =>
  selector.replace(/"[^"]*"|'[^']*'/g, (s) => " ".repeat(s.length));

/** Every class in a stylesheet's selectors, with the line it's first on. */
export const selectorClasses = (css: string): Map<string, number> => {
  const found = new Map<string, number>();
  for (const { text, at } of preludes(css)) {
    // An attribute selector's brackets hold no class: [href$=".pdf"], [data-layout=side].
    const bare = noStrings(text).replace(/\[[^\]]*\]/g, (s) => " ".repeat(s.length));
    for (const m of bare.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g))
      if (!found.has(m[1] as string)) found.set(m[1] as string, lineAt(css, at + m.index));
  }
  return found;
};

/** Every `data-…` attribute a stylesheet's selectors name, with the line it's first on. */
export const selectorData = (css: string): Map<string, number> => {
  const found = new Map<string, number>();
  for (const { text, at } of preludes(css))
    for (const m of noStrings(text).matchAll(/\[\s*(data-[a-z][\w-]*)/g))
      if (!found.has(m[1] as string)) found.set(m[1] as string, lineAt(css, at + m.index));
  return found;
};

/** Every file under a folder. */
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

/**
 * What the build ships that can carry a class or a data attribute: the class and data attributes
 * of its pages, the classes its scripts name, and its scripts' strings (for data attributes).
 */
export const shipped = (
  out: string,
): { classes: Set<string>; data: Set<string>; named: Set<string>; scripts: string } => {
  const classes = new Set<string>();
  const data = new Set<string>();
  const named = new Set<string>();
  let scripts = "";
  for (const file of walk(out)) {
    if (file.endsWith(".html") || file.endsWith(".svg")) {
      const html = readFileSync(file, "utf8");
      for (const m of html.matchAll(/\bclass="([^"]*)"/g))
        for (const name of (m[1] as string).split(/\s+/)) if (name) classes.add(name);
      for (const m of html.matchAll(/\s(data-[a-z][\w-]*)(?=[\s=>/])/g)) data.add(m[1] as string);
    } else if (/\.m?js$/.test(file)) {
      const js = readFileSync(file, "utf8");
      for (const name of classesIn(js)) named.add(name);
      scripts += `${namingText(js)}\n`;
    }
  }
  return { classes, data, named, scripts };
};

/**
 * What the source can render: the classes every file of code names, and its strings (for data
 * attributes). Wording, content and tests are left out (they hold words for people), and so is a
 * component's prose.
 */
export const source = (
  dirs: readonly string[] = SOURCE_DIRS,
): { classes: Set<string>; text: string } => {
  const classes = new Set<string>();
  let text = "";
  for (const dir of dirs)
    for (const file of walk(dir))
      if (SOURCE_FILE.test(file) && !NOT_SOURCE.test(file.replaceAll("\\", "/"))) {
        const code = readFileSync(file, "utf8");
        const astro = file.endsWith(".astro");
        for (const name of astro ? astroClasses(code) : classesIn(code)) classes.add(name);
        text += `${astro ? astroText(code) : namingText(code)}\n`;
      }
  return { classes, text };
};

/** An Astro component in parts: its frontmatter, its scripts, and its markup without comments or styles. */
const astroParts = (code: string): { front: string; scripts: string[]; markup: string } => {
  const fence = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(code);
  const scripts: string[] = [];
  const markup = code
    .slice(fence ? fence[0].length : 0)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, " ")
    .replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (_, js: string) => {
      scripts.push(js);
      return " ";
    });
  return { front: fence ? (fence[1] as string) : "", scripts, markup };
};

/** Each attribute expression of a component's markup, `name={…}`, with its attribute's name. */
const expressions = (markup: string): { name: string; body: string }[] => {
  const found: { name: string; body: string }[] = [];
  for (const m of markup.matchAll(/([\w:.-]+)=\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < markup.length && depth > 0; i++)
      if (markup[i] === "{") depth++;
      else if (markup[i] === "}") depth--;
    found.push({ name: m[1] as string, body: markup.slice(start, i - 1) });
  }
  return found;
};

/**
 * The text an Astro component can name a data attribute in: the strings of its frontmatter and
 * scripts, and in its markup each attribute's value and the strings of each attribute expression.
 * The words between its tags are prose, where an apostrophe is no quote, so they are left out; so
 * are its styles.
 */
export const astroText = (code: string): string => {
  const { front, scripts, markup } = astroParts(code);
  const out = [front, ...scripts].map(namingText);
  for (const { body } of expressions(markup)) out.push(namingText(body));
  // An attribute's plain value, `name="…"`.
  for (const m of markup.matchAll(/[\w:.-]+=(?:"([^"]*)"|'([^']*)')/g))
    out.push(m[1] ?? (m[2] as string));
  return out.filter(Boolean).join("\n");
};

/** An attribute, a property or a name that holds classes: `class`, `class:list`, `className`, `cls`, `gridClass`. */
const CLASS_NAME = String.raw`(?:class(?::list)?|className|cls|[a-z]\w*Class)`;

/**
 * The classes an Astro component names: those of its frontmatter and scripts (as `classesIn`
 * reads code), each class attribute's value, and each class expression's strings and object
 * keys. A name a class expression uses (`class={cls}`) stands for the strings of that name's
 * declaration in the frontmatter.
 */
export const astroClasses = (code: string): string[] => {
  const { front, scripts, markup } = astroParts(code);
  const found = [front, ...scripts].flatMap(classesIn);
  const frontScan = scan(front);
  for (const { name, body } of expressions(markup)) {
    found.push(...classesIn(body));
    if (!new RegExp(`^${CLASS_NAME}$`).test(name)) continue;
    const read = scan(body);
    for (const text of read.strings) found.push(...words(text.text));
    const names = blank(read.bare, read.strings);
    for (const m of names.matchAll(/[{,]\s*([A-Za-z_]\w*)\s*:/g)) found.push(m[1] as string);
    found.push(...declared(names, frontScan));
  }
  for (const m of markup.matchAll(
    new RegExp(String.raw`(?<![\w-])${CLASS_NAME}=(?:"([^"]*)"|'([^']*)')`, "g"),
  ))
    found.push(...words(m[1] ?? (m[2] as string)));
  return found;
};

/** What comes before a `/` that starts a regular expression rather than dividing. */
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof)\s*$/;

/**
 * Where the string that opens at an index closes. A template literal closes after the
 * expressions it holds, whatever strings and templates those hold.
 */
const endOfString = (code: string, at: number): number => {
  const quote = code[at];
  let j = at + 1;
  while (j < code.length && code[j] !== quote) {
    if (code[j] === "\\") j += 2;
    else if (quote === "`" && code[j] === "$" && code[j + 1] === "{")
      j = endOfHole(code, j + 2) + 1;
    else j++;
  }
  return j;
};

/** Where a template's `${…}` closes, from the index after its opening brace. */
const endOfHole = (code: string, from: number): number => {
  let depth = 0;
  let j = from;
  for (; j < code.length; j++) {
    const c = code[j];
    if (c === '"' || c === "'" || c === "`") j = endOfString(code, j);
    else if (c === "{") depth++;
    else if (c === "}" && depth-- === 0) break;
  }
  return j;
};

/** A string in code: its text, and where its quotes open and close. */
type Str = { readonly text: string; readonly at: number; readonly end: number };

/**
 * Code read once: its strings and template literals, and the code with its comments and regular
 * expressions blanked (the strings stay where they are).
 */
export const scan = (code: string): { strings: Str[]; bare: string } => {
  const strings: Str[] = [];
  let bare = "";
  let kept = 0;
  /** Blanks the code from `from` up to `to`, leaving the rest as it is. */
  const skip = (from: number, to: number): void => {
    bare += code.slice(kept, from) + " ".repeat(Math.max(0, to - from));
    kept = Math.max(to, from);
  };
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const next = code[i + 1];
    if (c === "/" && next === "/") {
      const end = code.indexOf("\n", i) < 0 ? code.length : code.indexOf("\n", i);
      skip(i, end);
      i = end;
    } else if (c === "/" && next === "*") {
      const end = code.indexOf("*/", i + 2) < 0 ? code.length : code.indexOf("*/", i + 2) + 2;
      skip(i, end);
      i = end - 1;
    } else if (c === "/" && REGEX_BEFORE.test(code.slice(Math.max(0, i - 8), i))) {
      // A regular expression: skipped whole, so a quote inside it doesn't start a string.
      let inClass = false;
      let j = i + 1;
      for (; j < code.length && code[j] !== "\n"; j++) {
        if (code[j] === "\\") j++;
        else if (code[j] === "[") inClass = true;
        else if (code[j] === "]") inClass = false;
        else if (code[j] === "/" && !inClass) break;
      }
      skip(i, j + 1);
      i = j;
    } else if (c === "<" && code.startsWith("!--", i + 1)) {
      const end = code.indexOf("-->", i) < 0 ? code.length : code.indexOf("-->", i) + 3;
      skip(i, end);
      i = end - 1;
    } else if (c === '"' || c === "'" || c === "`") {
      const j = Math.min(endOfString(code, i), code.length);
      strings.push({ text: code.slice(i + 1, j), at: i, end: j });
      i = j;
    }
  }
  bare += code.slice(kept);
  return { strings, bare };
};

/** The strings of code, one a line: what code can name a data attribute in. */
export const namingText = (code: string): string =>
  scan(code)
    .strings.map((s) => s.text)
    .join("\n");

/** Code with the inside of its strings blanked, so a word in one is not read as code. */
const blank = (bare: string, strings: readonly Str[]): string => {
  let out = "";
  let kept = 0;
  for (const s of strings) {
    out += bare.slice(kept, s.at + 1) + " ".repeat(Math.max(0, s.end - s.at - 1));
    kept = s.end;
  }
  return out + bare.slice(kept);
};

/**
 * A string without the expressions a template holds, and each expression's code. An expression
 * whose strings each start a new name (`${on ? " on" : ""}`) ends the name before it and leaves a
 * space; any other goes on with the name and leaves a `$`.
 */
const holes = (value: string): { fixed: string; inner: string[] } => {
  const inner: string[] = [];
  let fixed = "";
  for (let i = 0; i < value.length; i++)
    if (value[i] === "$" && value[i + 1] === "{") {
      const end = endOfHole(value, i + 2);
      const code = value.slice(i + 2, end);
      const strings = scan(code).strings;
      inner.push(code);
      fixed += strings.length > 0 && strings.every((s) => /^(?:\s|$)/.test(s.text)) ? " " : "$";
      i = end;
    } else fixed += value[i];
  return { fixed, inner };
};

/**
 * The whole class names in a class value. In a template, a name an expression fills
 * (`dot--${x}`) is none, and the strings of each expression are class values too
 * (`${wide ? " row--wide" : ""}`).
 */
const words = (value: string): string[] => {
  const { fixed, inner } = holes(value);
  return [
    ...fixed.split(/\s+/).filter((w) => /^-?[_a-zA-Z][\w-]*$/.test(w)),
    ...inner.flatMap((code) => scan(code).strings.flatMap((s) => words(s.text))),
  ];
};

/**
 * The class values a piece of code reaches by name: for each name that stands in it as a value,
 * the strings of that name's declaration (`const WAITING = "pic-wait"`), where the same file
 * declares it.
 */
const declared = (code: string, file: { strings: readonly Str[]; bare: string }): string[] => {
  const found: string[] = [];
  // A name stands for a class value on its own: not one that is compared, called, read into or
  // the question of a choice.
  const names = code.matchAll(
    /(?<![\w$.]|[!=]==?\s*)[A-Za-z_$][\w$]*(?![\w$]|\s*(?:[.([?]|[!=]==?))/g,
  );
  for (const m of new Set([...names].map((n) => n[0]))) {
    const made = new RegExp(
      String.raw`\b(?:const|let|var)\s+${m.replace(/\$/g, String.raw`\$`)}\b[^=;]*=(?!=)`,
    ).exec(file.bare);
    if (made)
      for (const text of stringsFrom(file, made.index + made[0].length).texts)
        found.push(...words(text));
  }
  return found;
};

/**
 * The strings of one expression, from where it starts to where it ends: at a `;`, or at a `,` or
 * a closing bracket that belongs to the code around it. A call's arguments, read from after its
 * opening bracket, end at the bracket that closes it.
 */
const stringsFrom = (
  { strings, bare }: { strings: readonly Str[]; bare: string },
  from: number,
  call = false,
): { texts: string[]; end: number } => {
  const found: string[] = [];
  let depth = 0;
  let next = strings.findIndex((s) => s.at >= from);
  let i = from;
  for (; i < bare.length; i++) {
    const s = next < 0 ? undefined : strings[next];
    if (s && s.at === i) {
      // A string that is compared (`kind === "note"`) is no class value.
      const compared =
        /[!=]==?\s*$/.test(bare.slice(Math.max(0, i - 6), i)) ||
        /^\s*[!=]==?/.test(bare.slice(s.end + 1, s.end + 7));
      if (!compared) found.push(s.text);
      i = s.end;
      next++;
      continue;
    }
    const c = bare[i] as string;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (c === ";" || (c === "," && depth === 0 && !call)) break;
  }
  return { texts: found, end: i };
};

/** A call that takes a selector, up to where its selector starts. */
const SELECTOR_CALL = /(?:\b(?:querySelector(?:All)?|closest|matches)|\$\$?)\((?:[\w$.\s]*,)?\s*$/;
/** A class in a selector: `.name`, whole (a name a template goes on to fill is none). */
const DOTTED = /\.(-?[_a-zA-Z][\w-]*)(?![\w$-])/g;

/**
 * The classes code names. Only these places name one: a class property or attribute
 * (`className = …`, `class: …`, `class="…"`, in code or in markup inside a string), a `classList`
 * or `setAttribute("class", …)` call, and a selector: a string handed to a call that takes one, or a string a part of which
 * starts with a dot (`".pv-frame"`, `"li > .on"`, `":not(.open)"`). A string anywhere else names
 * none, whatever word it holds.
 */
export const classesIn = (text: string): string[] => {
  const read = scan(text);
  const { strings, bare } = read;
  const found: string[] = [];
  const code = blank(bare, strings);
  /** The class values of the expression that starts at an index, by string or by name. */
  const valuesAt = (from: number, call = false): void => {
    const { texts, end } = stringsFrom(read, from, call);
    for (const value of texts) found.push(...words(value));
    found.push(...declared(code.slice(from, end), read));
  };
  for (const m of bare.matchAll(
    new RegExp(String.raw`(?<![\w-])["']?${CLASS_NAME}["']?\s*(?:\+?=(?!=)|:)\s*`, "g"),
  ))
    valuesAt(m.index + m[0].length);
  for (const m of bare.matchAll(
    /\bclassList\s*\??\.\s*(?:add|remove|toggle|contains|replace)\(|\bsetAttribute\(\s*["'`]class["'`]\s*,/g,
  ))
    valuesAt(m.index + m[0].length, true);
  for (const s of strings) {
    const { fixed, inner } = holes(s.text);
    // Markup in a string: `<span class="tbd">`, with its quotes escaped or not.
    for (const m of fixed.matchAll(/(?<![\w-])class=\\?["']([^"'\\]*)/g))
      found.push(...words(m[1] as string));
    const called = SELECTOR_CALL.test(bare.slice(Math.max(0, s.at - 80), s.at));
    for (const part of called ? [fixed] : fixed.split(/[\s,>+~]+/))
      if (called || /^(?::[\w-]+\()*\./.test(part))
        for (const m of part.matchAll(DOTTED)) found.push(m[1] as string);
    // What a template's expressions hold is code of its own.
    for (const hole of inner) found.push(...classesIn(hole));
  }
  return found;
};

/** Whether code's strings hold a name as a whole word. */
const named = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\w-])${name.replace(/[-]/g, "\\-")}(?![\\w-])`).test(text);

/** A data attribute as a script's `dataset` names it: `data-sel-group` is `selGroup`. */
const datasetKey = (attribute: string): string =>
  attribute.slice("data-".length).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** Runs the check. Returns the exit code. */
export const main = (out: string, root = "."): number => {
  const { classes, data, named: built, scripts } = shipped(join(root, out));
  const src = source(SOURCE_DIRS.map((d) => join(root, d)).filter((d) => existsSync(d)));
  const code = `${scripts}\n${src.text}`;
  const shown = new Set([...classes, ...built, ...src.classes]);
  const dead: string[] = [];
  for (const file of walk(join(root, STYLES)).filter(
    (f) => f.endsWith(".css") && !SKIP.has(f.split("/").at(-1) ?? ""),
  )) {
    const css = readFileSync(file, "utf8");
    for (const [name, line] of selectorClasses(css)) {
      if (shown.has(name) || name in ALLOWED || templated(name)) continue;
      dead.push(
        `${relative(root, file)}:${line}: .${name} matches nothing the site or its source shows`,
      );
    }
    for (const [name, line] of selectorData(css)) {
      if (data.has(name) || named(code, name) || named(code, datasetKey(name))) continue;
      dead.push(
        `${relative(root, file)}:${line}: [${name}] matches nothing the site or its source shows`,
      );
    }
  }
  for (const d of dead) console.error(d);
  if (dead.length > 0)
    console.error(
      `${dead.length} selector(s) are unused: remove their rules, or add a class to ALLOWED in apps/web/.mise/lib/dead-styles.ts with a reason.`,
    );
  return dead.length > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv[2] ?? "dist");
