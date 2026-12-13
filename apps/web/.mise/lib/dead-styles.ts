// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The dead-style check: after the build, every class selector in
 * `apps/web/src/styles` must match something: a class in the built pages or scripts, or one the source can
 * render (a component's markup shows a class even when no content uses it yet, such as the photo
 * timeline before an album has two photos). `web:build` runs it:
 * `node .mise/lib/dead-styles.ts [dist]`, from apps/web/.
 *
 * Only the places code can name a class count as a use: the strings in scripts and source files,
 * and a component's class expressions. A word in a comment, in a page's prose or in a variable's
 * name is not a use, so a class named like an ordinary word (`.note`, `.open`) still has to be
 * shown somewhere.
 *
 * A class made from a template (`dot--${language}`, `r-${ratio}`) counts through its prefix. The
 * few that nothing can show are in `ALLOWED`, each with its reason.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The stylesheets. */
const STYLES = "src/styles";
/** The generated token file holds no selectors worth checking. */
const SKIP = new Set(["tokens.css", "fonts.css"]);

/**
 * Classes nothing in the build can show, and why each is kept. Keep this list short: a class here
 * is one the check can't vouch for.
 */
export const ALLOWED: Readonly<Record<string, string>> = {};

/** Where the source that renders classes lives, from the site's folder (web:build runs in apps/web/). */
const SOURCE_DIRS = ["src", "../../packages"];
/** Source files that can hold a class name (stylesheets don't count: they're what's checked). */
const SOURCE_FILE = /\.(astro|[cm]?[jt]sx?|mdx?)$/;

/** Every class in a stylesheet's selectors, with the line it's first on. */
export const selectorClasses = (css: string): Map<string, number> => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const found = new Map<string, number>();
  let start = 0;
  // A prelude is the text before a `{` that isn't inside a declaration block.
  const blocks: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      const prelude = text.slice(start, i);
      const isRule = !prelude.trim().startsWith("@");
      const insideDeclarations = blocks.length > 0 && blocks.at(-1) === true;
      if (isRule && !insideDeclarations) {
        for (const m of prelude.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
          const line = text.slice(0, start + m.index).split("\n").length;
          if (!found.has(m[1] as string)) found.set(m[1] as string, line);
        }
      }
      blocks.push(isRule);
      start = i + 1;
    } else if (c === "}") {
      blocks.pop();
      start = i + 1;
    } else if (c === ";") {
      // A declaration, or a statement at-rule such as @import, ends a prelude.
      start = i + 1;
    }
  }
  return found;
};

/** Every file under a folder. */
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

/**
 * What the build ships that can carry a class: the class attributes of its pages, and the strings
 * in its scripts.
 */
export const shipped = (out: string): { classes: Set<string>; scripts: string } => {
  const classes = new Set<string>();
  let scripts = "";
  for (const file of walk(out)) {
    if (file.endsWith(".html") || file.endsWith(".svg")) {
      const html = readFileSync(file, "utf8");
      for (const m of html.matchAll(/\bclass="([^"]*)"/g))
        for (const name of (m[1] as string).split(/\s+/)) if (name) classes.add(name);
    } else if (/\.m?js$/.test(file)) scripts += `${namingText(readFileSync(file, "utf8"))}\n`;
  }
  return { classes, scripts };
};

/**
 * What the source can render: every file's text, and the prefixes of classes built from a
 * template, such as `dot--` from `dot--${lang}`.
 */
export const source = (
  dirs: readonly string[] = SOURCE_DIRS,
): { text: string; prefixes: string[] } => {
  let text = "";
  let raw = "";
  for (const dir of dirs)
    for (const file of walk(dir))
      if (SOURCE_FILE.test(file) && !file.includes("node_modules")) {
        const code = readFileSync(file, "utf8");
        raw += `${code}\n`;
        text += `${namingText(code)}\n`;
      }
  const prefixes = [
    ...new Set([...raw.matchAll(/([a-z][\w-]*-)\$\{/g)].map((m) => m[1] as string)),
  ];
  return { text, prefixes };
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

/** Whether a script mentions a class name as a whole word. */
const inScripts = (scripts: string, name: string): boolean =>
  new RegExp(`(?<![\\w-])${name.replace(/[-]/g, "\\-")}(?![\\w-])`).test(scripts);

/** Runs the check. Returns the exit code. */
export const main = (out: string, root = "."): number => {
  const { classes, scripts } = shipped(join(root, out));
  const src = source(SOURCE_DIRS.map((d) => join(root, d)).filter((d) => existsSync(d)));
  const dead: string[] = [];
  for (const file of walk(join(root, STYLES)).filter(
    (f) => f.endsWith(".css") && !SKIP.has(f.split("/").at(-1) ?? ""),
  )) {
    for (const [name, line] of selectorClasses(readFileSync(file, "utf8"))) {
      if (
        classes.has(name) ||
        name in ALLOWED ||
        inScripts(scripts, name) ||
        inScripts(src.text, name) ||
        src.prefixes.some((p) => name.startsWith(p))
      )
        continue;
      dead.push(
        `${relative(root, file)}:${line}: .${name} matches nothing the site or its source shows`,
      );
    }
  }
  for (const d of dead) console.error(d);
  if (dead.length > 0)
    console.error(
      `${dead.length} class(es) are unused: remove their rules, or add them to ALLOWED in apps/web/.mise/lib/dead-styles.ts with a reason.`,
    );
  return dead.length > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv[2] ?? "dist");
