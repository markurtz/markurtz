// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The test layout's rules, as functions over file paths and text, so the lint in
// .mise/tests/unit/rules/tests.test.ts can check every test file and its own tests can check the
// rules.

/** The tiers, each a folder under a `tests/` folder. */
export const TIERS = ["unit", "integration", "e2e", "helpers", "fixtures"] as const;

/** Every `tests/` folder: a project's, the workflows', the mise tasks', and the joined tests. */
const ROOT = /^((?:(?:apps|packages|tools)\/[^/]+\/|infra\/|\.github\/|\.mise\/)?)tests\//;

/** The files a `tests/` folder may hold beside its tiers: its guide and its TypeScript config. */
const BESIDE = /^(?:README\.md|tsconfig\.json)$/;

/**
 * The joined tests' own project files: they are a project of their own, at the root, with a
 * package, Vitest and Playwright configs, and their mise tasks.
 */
const JOINED_PROJECT =
  /^(?:package\.json|vitest\.config\.ts|playwright\.config\.ts|\.mise\/(?:config\.toml|tasks\/[^/]+))$/;

/** Where a test file's unit tests may look instead of mirroring one source file. */
const RULES_FOLDERS = ["source/", "rules/"];

/**
 * The problem with a file's place in the layout, or nothing.
 *
 * @param file A repo path under a `tests/` folder.
 */
export const layoutProblem = (file: string): string | undefined => {
  const root = ROOT.exec(file);
  if (!root) return "sits outside every tests/ folder";
  const [prefix = "", owner = ""] = root;
  const inside = file.slice(prefix.length);
  if (BESIDE.test(inside) || (owner === "" && JOINED_PROJECT.test(inside))) return undefined;
  const m = /^([^/]+)\/(.+)$/.exec(inside);
  if (!m) return "sits outside a tier folder (tests/unit, integration, e2e, helpers or fixtures)";
  const [, tier = "", rest = ""] = m;
  if (!(TIERS as readonly string[]).includes(tier))
    return `sits in tests/${tier}/, which is not a tier (${TIERS.join(", ")})`;
  if (owner === "" && tier === "unit")
    return "is a unit test in the root tests/, which holds only tests that join projects: workflow tests go in .github/tests/, mise and repo tests in .mise/tests/";
  if (tier === "helpers")
    return /\.(test|spec)\.ts$/.test(rest) && rest !== "TEMPLATE.test.ts"
      ? "is a test in tests/helpers/, which holds only shared setup and the template"
      : undefined;
  if (tier === "fixtures")
    return /\.[cm]?[jt]s$/.test(rest)
      ? "is code in tests/fixtures/, which holds only recorded data"
      : undefined;
  // Playwright runs a project's browser tests; Vitest drives a tool's own app, and asks the live
  // domains what infra/ says of them, which takes no browser.
  if (tier === "e2e" && (owner.startsWith("tools/") || owner === "infra/"))
    return rest.endsWith(".test.ts") ? undefined : "is not a .test.ts file (Vitest)";
  if (tier === "e2e")
    return rest.endsWith(".spec.ts") ? undefined : "is not a .spec.ts file (Playwright)";
  // OpenTofu's own tests, which `tofu test` runs.
  if (owner === "infra/" && tier === "unit" && rest.endsWith(".tftest.hcl")) return undefined;
  if (!rest.endsWith(".test.ts")) return "is not a .test.ts file";
  if (tier === "unit" && rest.endsWith(".browser.test.ts") && !rest.startsWith("scripts/"))
    return "is a browser test outside tests/unit/scripts/";
  return undefined;
};

/** The endings a mirrored source file may have; mise tasks may be bash, with none, or a .sh library. */
const CODE = [".ts", ".tsx", ".js", ".astro", ""];
const SCRIPT = [".ts", "", ".sh"];

/** Every ending in `exts` on `base`. */
const withEnds = (base: string, exts: string[]): string[] => exts.map((ext) => `${base}${ext}`);

/**
 * The source files a unit test may mirror:
 *
 * - a project's `tests/unit/lib/html.test.ts` → its `src/lib/html.ts`, and its
 *   `tests/unit/mise/colors.test.ts` → its `.mise/lib/colors.ts` or its task `.mise/tasks/colors`
 *   (infra's TypeScript tests sit in `tests/unit/ts/`, as OpenTofu's own tests copy the rest of
 *   that folder);
 * - the site's `tests/unit/components/Icon.test.ts` → its own component, or the icon package's
 *   `src/astro/Icon.astro`, which only the site can draw;
 * - `.github/tests/unit/scripts/x.test.ts` → `.github/scripts/x.mjs`;
 * - `.mise/tests/unit/lib/x.test.ts` → `.mise/lib/x.ts` (or `x.sh`), and
 *   `.mise/tests/unit/repo/y.test.ts` → the task `.mise/tasks/repo/y`.
 *
 * Tests in a `source/` or `rules/` folder are rules over the whole source, and the rest of
 * `.github/tests/unit/` are rules over every workflow and action; they mirror nothing.
 *
 * @returns The candidate source paths, or nothing for a rules test.
 */
export const mirrorsOf = (file: string): string[] | undefined => {
  const root = ROOT.exec(file);
  const m = root && /^unit\/(.+?)(?:\.browser)?\.test\.ts$/.exec(file.slice(root[0].length));
  if (!root || !m) return [];
  const owner = root[1] as string;
  const path = m[1] as string;
  if (RULES_FOLDERS.some((folder) => path.startsWith(folder))) return undefined;
  if (owner === ".github/")
    return path.startsWith("scripts/")
      ? withEnds(`.github/${path}`, [".mjs", ".js", ".ts"])
      : undefined;
  if (owner === ".mise/")
    return path.startsWith("lib/")
      ? withEnds(`.mise/${path}`, SCRIPT)
      : withEnds(`.mise/tasks/${path}`, SCRIPT);
  if (owner === "infra/" && path.startsWith("ts/"))
    return withEnds(`infra/.mise/lib/${path.slice("ts/".length)}`, SCRIPT);
  if (path.startsWith("mise/"))
    return ["lib", "tasks"].flatMap((folder) =>
      withEnds(`${owner}.mise/${folder}/${path.slice("mise/".length)}`, SCRIPT),
    );
  // The site draws the icon package's components with its own renderer, so it tests them.
  const shared =
    owner === "apps/web/" && path.startsWith("components/")
      ? [`packages/icons/src/astro/${path.slice("components/".length)}.astro`]
      : [];
  return [...withEnds(`${owner}src/${path}`, CODE), ...shared];
};

// REUSE-IgnoreStart
/** The first line every test file starts with. */
export const HEADER_LINE = "// SPDX-License-Identifier: Apache-2.0\n";
// REUSE-IgnoreEnd

/**
 * Content written by hand instead of by a builder in apps/web/tests/helpers/builders.ts: an object
 * literal that opens with an entry's id and data, or a record's slug and title, on one line or
 * several. A literal passed straight to a call, such as a builder's overrides, opens after `(`
 * (on the same line or the next) and doesn't count.
 */
const HAND_BUILT = [
  /(?<!\(\s*)\{\s*id: "[^"]+",\s*data: \{/,
  /(?<!\(\s*)\{\s*slug: "[^"]+",\s*title: "/,
];

/** The problem with a test file's text, or nothing. */
export const textProblem = (file: string, text: string): string | undefined => {
  if (!text.startsWith(HEADER_LINE)) return "does not start with the SPDX header";
  if (!/(?:^|\/)tests\/helpers\//.test(file) && HAND_BUILT.some((r) => r.test(text)))
    return "builds a content record by hand: use a builder from apps/web/tests/helpers/builders.ts";
  return undefined;
};
