// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The headers `_headers` gives one path, worked out as Cloudflare's static assets do
 * (https://developers.cloudflare.com/workers/static-assets/headers/): every rule whose pattern
 * matches the path applies, in file order; `! Name` removes what earlier rules added; a header a
 * second rule sets again is joined to the first with a comma. A `*` matches any run of
 * characters, none included, and `:name` one path segment. Rules for a host are left out.
 *
 * @module
 */

/** One rule of `_headers`: its pattern, the headers it removes and the ones it sets. */
interface Rule {
  readonly pattern: RegExp;
  readonly unset: string[];
  readonly set: [string, string][];
}

const escapeRegex = (text: string): string => text.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");

/** A rule's path pattern as a regular expression over a whole path. */
const patternOf = (path: string): RegExp =>
  new RegExp(
    `^${path
      .split("*")
      .map(escapeRegex)
      .join(".*")
      .replace(/:[A-Za-z]\w*/g, "[^/]+")}$`,
  );

/** The path rules in a `_headers` file, in order. */
const rulesOf = (text: string): Rule[] => {
  const rules: (Rule & { host: boolean })[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({
        pattern: patternOf(line.trim()),
        host: line.startsWith("https://"),
        unset: [],
        set: [],
      });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) throw new Error(`A header before any rule: ${line}`);
    const body = line.trim();
    if (body.startsWith("! ")) rule.unset.push(body.slice(2).trim().toLowerCase());
    else {
      const at = body.indexOf(":");
      rule.set.push([body.slice(0, at).trim().toLowerCase(), body.slice(at + 1).trim()]);
    }
  }
  return rules.filter((r) => !r.host);
};

/**
 * The headers `_headers` sends for a path from the site's root (`/clients/`), by lowercase name.
 */
export const headersFor = (text: string, path: string): Map<string, string> => {
  const out = new Map<string, string>();
  const seen = new Set<string>();
  for (const rule of rulesOf(text).filter((r) => r.pattern.test(path))) {
    for (const name of rule.unset) out.delete(name);
    for (const [name, value] of rule.set) {
      const before = out.get(name);
      out.set(name, seen.has(name) && before !== undefined ? `${before}, ${value}` : value);
      seen.add(name);
    }
  }
  return out;
};
