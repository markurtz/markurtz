// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The test layout's rules, as functions over file paths
// and text, so the lint in tests/unit/source/tests.test.ts can check every test file and its own
// tests can check the rules.

/** The tiers, each a folder under a `tests/` folder. */
export const TIERS = ["unit", "integration", "e2e", "helpers", "fixtures"] as const;

/** The one file allowed beside the tier folders. */
const GUIDE = /^(?:(?:apps|packages|tools)\/[^/]+\/|infra\/)?tests\/README\.md$/;

/** Where a test file's unit tests may look instead of mirroring one source file. */
const RULES_FOLDER = "source";

/** The workflow tests: contract rules over every workflow, and the scripts' own tests. */
const GITHUB_FOLDER = "github";

/**
 * The problem with a file's place in the layout, or nothing.
 *
 * @param file A repo path under a `tests/` folder.
 */
export const layoutProblem = (file: string): string | undefined => {
  if (GUIDE.test(file)) return undefined;
  const m = /^(?:(?:apps|packages|tools)\/[^/]+\/|infra\/)?tests\/([^/]+)\/(.+)$/.exec(file);
  if (!m) return "sits outside a tier folder (tests/unit, integration, e2e, helpers or fixtures)";
  const [, tier, rest] = m as unknown as [string, string, string];
  if (!(TIERS as readonly string[]).includes(tier))
    return `sits in tests/${tier}/, which is not a tier (${TIERS.join(", ")})`;
  if (tier === "helpers")
    return /\.(test|spec)\.ts$/.test(rest) && rest !== "TEMPLATE.test.ts"
      ? "is a test in tests/helpers/, which holds only shared setup and the template"
      : undefined;
  if (tier === "fixtures")
    return /\.[cm]?[jt]s$/.test(rest)
      ? "is code in tests/fixtures/, which holds only recorded data"
      : undefined;
  if (tier === "e2e")
    return rest.endsWith(".spec.ts") ? undefined : "is not a .spec.ts file (Playwright)";
  // OpenTofu's own tests, which `tofu test` runs.
  if (file.startsWith("infra/tests/unit/") && rest.endsWith(".tftest.hcl")) return undefined;
  if (!rest.endsWith(".test.ts")) return "is not a .test.ts file";
  if (tier === "unit" && rest.endsWith(".browser.test.ts") && !rest.startsWith("scripts/"))
    return "is a browser test outside tests/unit/scripts/";
  return undefined;
};

/**
 * The source files a unit test may mirror: `tests/unit/lib/html.test.ts` →
 * `src/lib/html.ts`; `tests/unit/tasks/x/y.test.ts` → `.mise/tasks/x/y.ts` (or the
 * bash task `y`, or the library `y.sh`);
 * `tests/unit/github/scripts/x.test.ts` → `.github/scripts/x.mjs`; a package's tests mirror its
 * own `src/`. Tests in `tests/unit/source/` are rules over the whole source, and the rest of
 * `tests/unit/github/` are rules over every workflow and action; they mirror nothing.
 *
 * @returns The candidate source paths, or nothing for a rules test.
 */
export const mirrorsOf = (file: string): string[] | undefined => {
  const m = /^((?:apps|packages|tools)\/[^/]+\/)?tests\/unit\/(.+?)(\.browser)?\.test\.ts$/.exec(
    file,
  );
  if (!m) return [];
  const [, pkg = "", path] = m as unknown as [string, string | undefined, string];
  if (path.startsWith(`${RULES_FOLDER}/`)) return undefined;
  if (!pkg && path.startsWith(`${GITHUB_FOLDER}/scripts/`))
    return [".mjs", ".js", ".ts"].map(
      (ext) => `.github/scripts/${path.slice(`${GITHUB_FOLDER}/scripts/`.length)}${ext}`,
    );
  if (!pkg && path.startsWith(`${GITHUB_FOLDER}/`)) return undefined;
  const base = path.startsWith("tasks/")
    ? `.mise/tasks/${path.slice("tasks/".length)}`
    : `${pkg}src/${path}`;
  // Tasks may be bash: a script with no extension, or a sourced .sh library.
  return [".ts", ".js", ".astro", "", ...(path.startsWith("tasks/") ? [".sh"] : [])].map(
    (ext) => `${base}${ext}`,
  );
};

// REUSE-IgnoreStart
/** The first line every test file starts with. */
export const HEADER_LINE = "// SPDX-License-Identifier: Apache-2.0\n";
// REUSE-IgnoreEnd

/**
 * Content written by hand instead of by a builder in tests/helpers/builders.ts: an object
 * literal that opens with an entry's id and data, or a record's slug and title. A literal passed
 * straight to a call, such as a builder's overrides, opens after `(` and doesn't count.
 */
const HAND_BUILT = [
  /(?:^|[^(\s])\s*\{\s*\n\s*id: "[^"]+",\s*\n\s*data: \{/m,
  /(?:^|[^(\s])\s*\{\s*\n\s*slug: "[^"]+",\s*\n\s*title: "/m,
];

/** The problem with a test file's text, or nothing. */
export const textProblem = (file: string, text: string): string | undefined => {
  if (!text.startsWith(HEADER_LINE)) return "does not start with the SPDX header";
  if (!/(?:^|\/)tests\/helpers\//.test(file) && HAND_BUILT.some((r) => r.test(text)))
    return "builds a content record by hand: use a builder from tests/helpers/builders.ts";
  return undefined;
};
