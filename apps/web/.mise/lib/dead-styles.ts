// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The dead-style check: after the build, every class and every `[data-…]` attribute in a selector
 * of `apps/web/src/styles` must match something: one in the built pages or scripts, or one the
 * source can render (a component's markup shows a class even when no content uses it yet, such as
 * the photo timeline before an album has two photos). `web:build` runs it:
 * `node .mise/lib/dead-styles.ts [dist]`, from apps/web/.
 *
 * Only the places code can name a class count as a use: the strings in scripts and source files,
 * a component's attribute values and its class expressions. A word in a comment, in a page's
 * prose, in the site's wording (src/i18n/), in its content (src/content/), in a test or in a
 * variable's name is not a use, so a class named like an ordinary word (`.note`, `.open`) still
 * has to be shown somewhere.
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
 * from a photo's shape, or a word from content. Each family names the values its template can
 * make and where it is made; a class in the family with any other value is checked like the rest.
 */
export const TEMPLATED: readonly {
  readonly prefix: string;
  readonly values: RegExp;
  readonly from: string;
}[] = [
  { prefix: "r-", values: /^\d{1,2}$/, from: "a photo's shape in grid rows (src/lib/ratio.ts)" },
  { prefix: "pg-", values: /^[1-9]$/, from: "a tile's width in columns (src/lib/ratio.ts)" },
  { prefix: "smap-r--", values: /^[1-3]$/, from: "a region's shade on the map (StudioMap.astro)" },
  { prefix: "cg-blk--", values: /^[a-z]+$/, from: "a block's type (scripts/clients/grid.ts)" },
  {
    prefix: "dot--",
    values: /^[a-z]+$/,
    from: "a project's language, from content (RepoCard.astro)",
  },
  {
    prefix: "status--",
    values: /^[a-z-]+$/,
    from: "a project's status, from content (RepoCard.astro)",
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
 * of its pages, and the strings in its scripts.
 */
export const shipped = (
  out: string,
): { classes: Set<string>; data: Set<string>; scripts: string } => {
  const classes = new Set<string>();
  const data = new Set<string>();
  let scripts = "";
  for (const file of walk(out)) {
    if (file.endsWith(".html") || file.endsWith(".svg")) {
      const html = readFileSync(file, "utf8");
      for (const m of html.matchAll(/\bclass="([^"]*)"/g))
        for (const name of (m[1] as string).split(/\s+/)) if (name) classes.add(name);
      for (const m of html.matchAll(/\s(data-[a-z][\w-]*)(?=[\s=>/])/g)) data.add(m[1] as string);
    } else if (/\.m?js$/.test(file)) scripts += `${namingText(readFileSync(file, "utf8"))}\n`;
  }
  return { classes, data, scripts };
};

/**
 * What the source can render: the text of every file that code can name a class in. Wording,
 * content and tests are left out (they hold words for people), and so is a component's prose.
 */
export const source = (dirs: readonly string[] = SOURCE_DIRS): { text: string } => {
  let text = "";
  for (const dir of dirs)
    for (const file of walk(dir))
      if (SOURCE_FILE.test(file) && !NOT_SOURCE.test(file.replaceAll("\\", "/"))) {
        const code = readFileSync(file, "utf8");
        text += `${file.endsWith(".astro") ? astroText(code) : namingText(code)}\n`;
      }
  return { text };
};

/**
 * The text an Astro component can name a class in: the strings of its frontmatter and scripts,
 * and in its markup each attribute's value and each attribute expression. The words between its
 * tags are prose, where an apostrophe is no quote, so they are left out; so are its styles.
 */
export const astroText = (code: string): string => {
  const out: string[] = [];
  const fence = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(code);
  if (fence) out.push(namingText(fence[1] as string));
  let markup = code
    .slice(fence ? fence[0].length : 0)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, " ");
  markup = markup.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (_, js: string) => {
    out.push(namingText(js));
    return " ";
  });
  // An attribute's expression, `name={…}`: its strings, and a class expression whole.
  for (const m of markup.matchAll(/([\w:.-]+)=\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < markup.length && depth > 0; i++)
      if (markup[i] === "{") depth++;
      else if (markup[i] === "}") depth--;
    const body = markup.slice(start, i - 1);
    out.push(/^class(?::list)?$/.test(m[1] as string) ? body : "", namingText(body));
  }
  // An attribute's plain value, `name="…"`.
  for (const m of markup.matchAll(/[\w:.-]+=(?:"([^"]*)"|'([^']*)')/g))
    out.push(m[1] ?? (m[2] as string));
  return out.filter(Boolean).join("\n");
};

/** What comes before a `/` that starts a regular expression rather than dividing. */
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof)\s*$/;

/**
 * The text code can name a class in: every string and template literal, and every Astro class
 * expression (`class={…}`, `class:list={…}`), with comments and everything else left out.
 */
export const namingText = (code: string): string => {
  const out: string[] = [];
  // A component's class expressions name classes as object keys too: `{ open: isOpen }`.
  for (const m of code.matchAll(/\bclass(?::list)?=\{/g)) {
    let depth = 1;
    let i = (m.index as number) + m[0].length;
    const start = i;
    for (; i < code.length && depth > 0; i++)
      if (code[i] === "{") depth++;
      else if (code[i] === "}") depth--;
    out.push(code.slice(start, i - 1));
  }
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const next = code[i + 1];
    if (c === "/" && next === "/")
      i = code.indexOf("\n", i) < 0 ? code.length : code.indexOf("\n", i);
    else if (c === "/" && next === "*")
      i = code.indexOf("*/", i + 2) < 0 ? code.length : code.indexOf("*/", i + 2) + 1;
    else if (c === "/" && REGEX_BEFORE.test(code.slice(Math.max(0, i - 8), i))) {
      // A regular expression: skipped whole, so a quote inside it doesn't start a string.
      let inClass = false;
      let j = i + 1;
      for (; j < code.length && code[j] !== "\n"; j++) {
        if (code[j] === "\\") j++;
        else if (code[j] === "[") inClass = true;
        else if (code[j] === "]") inClass = false;
        else if (code[j] === "/" && !inClass) break;
      }
      i = j;
    } else if (c === "<" && code.startsWith("!--", i + 1))
      i = code.indexOf("-->", i) < 0 ? code.length : code.indexOf("-->", i) + 2;
    else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < code.length && code[j] !== c) j += code[j] === "\\" ? 2 : 1;
      out.push(code.slice(i + 1, j));
      i = j;
    }
  }
  return out.join("\n");
};

/** Whether code's strings mention a name as a whole word. */
const named = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\w-])${name.replace(/[-]/g, "\\-")}(?![\\w-])`).test(text);

/** A data attribute as a script's `dataset` names it: `data-sel-group` is `selGroup`. */
const datasetKey = (attribute: string): string =>
  attribute.slice("data-".length).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** Runs the check. Returns the exit code. */
export const main = (out: string, root = "."): number => {
  const { classes, data, scripts } = shipped(join(root, out));
  const src = source(SOURCE_DIRS.map((d) => join(root, d)).filter((d) => existsSync(d)));
  const code = `${scripts}\n${src.text}`;
  const dead: string[] = [];
  for (const file of walk(join(root, STYLES)).filter(
    (f) => f.endsWith(".css") && !SKIP.has(f.split("/").at(-1) ?? ""),
  )) {
    const css = readFileSync(file, "utf8");
    for (const [name, line] of selectorClasses(css)) {
      if (classes.has(name) || name in ALLOWED || templated(name) || named(code, name)) continue;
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
