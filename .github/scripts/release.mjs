// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The release steps release.yml runs, with no dependencies beyond Node.
 *
 * - `next [--version X.Y.Z] [--patch-only]`: prints the next version. A forced version wins;
 *   otherwise the Conventional Commits since the last v* tag decide: a breaking change bumps
 *   major (minor before 1.0), feat bumps minor, anything else patch. `--patch-only` (release/*
 *   branches) never goes past a patch. Prints nothing when there is nothing to release.
 * - `prepare <version>`: moves CHANGELOG.md's [Unreleased] section to `## [<version>] - <date>`
 *   (written from the commits when [Unreleased] is empty) and sets package.json's version.
 * - `notes <version>`: prints that version's CHANGELOG section, for the GitHub release.
 * - `backport <version> <ref>`: copies that version's section from `<ref>`'s CHANGELOG.md (a
 *   release/* branch) into this one, below [Unreleased], with its link.
 * - `held`: lists every held fact still in content/ and src/ (N-090), each with its file and
 *   line, and fails when there is one. `prepare` runs it first, so a release never tags while a
 *   guess (`⟦…⟧`) or a missing fact (`[confirm …]`) remains. PR and dev builds still show them.
 *
 * Usage: node .github/scripts/release.mjs next|prepare|notes|backport|held ...
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const CHANGELOG = "CHANGELOG.md";
const PACKAGE = "package.json";
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;
/** Commit types that make a release on their own, and the CHANGELOG heading for each. */
const SECTIONS = { feat: "Added", fix: "Fixed", perf: "Changed", refactor: "Changed", revert: "Changed" };

/** Where held facts can be: the words and the code that writes words. */
const HELD_ROOTS = ["content", "src"];
/** A guess, a missing fact, and the data flags that render as held (a `tbd:` list, `guessed: true`). */
const HELD = /⟦[^⟧\n]*⟧|\[confirm[^\]\n]*\]|^\s*tbd:|^\s*guessed:\s*true\b/g;
/**
 * Code that shows or implements the marks rather than holding a fact says so: on a line, or once
 * anywhere in a file with `held-guard: ignore-file`.
 */
const HELD_IGNORE = "held-guard: ignore";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const repoUrl = () => `https://github.com/${process.env.GITHUB_REPOSITORY || "markurtz/markurtz"}`;

/** The newest v* tag reachable from HEAD, or "" before the first release. */
export const lastTag = () => {
  try {
    return execFileSync("git", ["describe", "--tags", "--abbrev=0", "--match", "v*"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

/** The Conventional Commits since `tag`: { type, breaking, subject }. */
export const commits = (tag) =>
  git("log", "--format=%s%x1f%b%x1e", tag ? `${tag}..HEAD` : "HEAD")
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject, body = ""] = entry.split("\x1f");
      const match = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/.exec(subject);
      return {
        type: match?.[1] ?? "",
        breaking: Boolean(match?.[2]) || /^BREAKING[ -]CHANGE:/m.test(body),
        subject: match?.[3] ?? subject,
      };
    })
    .filter((c) => c.type !== "release");

export const next = (args) => {
  const forced = args[args.indexOf("--version") + 1];
  if (args.includes("--version") && forced) {
    if (!SEMVER.test(forced)) throw new Error(`--version ${forced} is not X.Y.Z or X.Y.Z-pre`);
    return forced;
  }
  const tag = lastTag();
  const found = commits(tag);
  const [major, minor, patch] = (tag ? tag.slice(1) : "0.0.0").split(/[.-]/).map(Number);
  let bump = "";
  if (found.some((c) => c.breaking)) bump = major === 0 ? "minor" : "major";
  else if (found.some((c) => c.type === "feat")) bump = "minor";
  else if (found.some((c) => c.type in SECTIONS)) bump = "patch";
  if (bump && args.includes("--patch-only")) bump = "patch";
  if (!bump) return "";
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
};

/** CHANGELOG.md split around its [Unreleased] section. */
export const splitChangelog = (text) => {
  const start = text.indexOf("## [Unreleased]");
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [Unreleased] section`);
  const bodyStart = text.indexOf("\n", start) + 1;
  const rest = text.slice(bodyStart);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return { head: text.slice(0, start), body: rest.slice(0, end < 0 ? rest.length : end), tail: end < 0 ? "" : rest.slice(end) };
};

/**
 * Every held fact in the tracked files under content/ and src/, skipping templates (a path part
 * starting with `_`), the READMEs that explain the marks, and code marked `held-guard: ignore`.
 */
export const heldFacts = () =>
  git("ls-files", "-z", "--", ...HELD_ROOTS)
    .split("\0")
    .filter((file) => file && !file.split("/").some((part) => part.startsWith("_") || part === "README.md"))
    .flatMap((file) => {
      let text;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        return [];
      }
      if (text.includes("\0") || text.includes(`${HELD_IGNORE}-file`)) return [];
      return text.split("\n").flatMap((line, i) =>
        line.includes(HELD_IGNORE)
          ? []
          : [...line.matchAll(HELD)].map((m) => `${file}:${i + 1}: ${m[0].trim()}`),
      );
    });

/** Fails with every held fact's file and line while any remains. */
export const held = () => {
  const found = heldFacts();
  if (found.length === 0) return;
  throw new Error(
    `${found.length} held facts remain; fill or remove each before a release:\n${found.join("\n")}`,
  );
};

export const prepare = (version) => {
  if (!SEMVER.test(version ?? "")) throw new Error("prepare needs a version, such as 1.2.3");
  held();
  const tag = lastTag();
  const { head, body, tail } = splitChangelog(readFileSync(CHANGELOG, "utf8"));
  let notes = body.trim();
  if (!notes) {
    const groups = {};
    for (const c of commits(tag).filter((x) => x.type in SECTIONS || x.breaking))
      (groups[SECTIONS[c.type] ?? "Changed"] ??= []).push(`- ${c.breaking ? "**Breaking:** " : ""}${c.subject}`);
    notes = ["Added", "Changed", "Fixed"]
      .filter((h) => groups[h])
      .map((h) => `### ${h}\n\n${groups[h].join("\n")}`)
      .join("\n\n");
  }
  const date = new Date().toISOString().slice(0, 10);
  const links = tail
    .replace(/^\[Unreleased\]: .*$/m, `[Unreleased]: ${repoUrl()}/compare/v${version}...HEAD`)
    .replace(
      /^(\[Unreleased\]: .*)$/m,
      `$1\n[${version}]: ${tag ? `${repoUrl()}/compare/${tag}...v${version}` : `${repoUrl()}/releases/tag/v${version}`}`,
    );
  writeFileSync(CHANGELOG, `${head}## [Unreleased]\n\n## [${version}] - ${date}\n\n${notes}\n\n${links}`);
  const pkg = JSON.parse(readFileSync(PACKAGE, "utf8"));
  pkg.version = version;
  writeFileSync(PACKAGE, `${JSON.stringify(pkg, null, 2)}\n`);
};

export const section = (text, version) => {
  const start = text.indexOf(`## [${version}]`);
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [${version}] section`);
  const rest = text.slice(text.indexOf("\n", start) + 1);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return { header: text.slice(start, text.indexOf("\n", start)), body: rest.slice(0, end < 0 ? rest.length : end).trim() };
};

export const notes = (version) => section(readFileSync(CHANGELOG, "utf8"), version).body;

export const backport = (version, ref) => {
  const theirs = git("show", `${ref}:${CHANGELOG}`);
  const { header, body } = section(theirs, version);
  // A plain prefix match, not a pattern built from the command line (CodeQL js/regex-injection).
  const link = theirs.split("\n").find((line) => line.startsWith(`[${version}]: `));
  const { head, body: unreleased, tail } = splitChangelog(readFileSync(CHANGELOG, "utf8"));
  const links = link ? tail.replace(/^(\[Unreleased\]: .*)$/m, `$1\n${link}`) : tail;
  // One blank line around [Unreleased]'s own entries, or just one below it when it has none.
  const kept = unreleased.trim() ? `\n${unreleased.trim()}\n` : "";
  writeFileSync(CHANGELOG, `${head}## [Unreleased]\n${kept}\n${header}\n\n${body}\n\n${links}`);
};

/**
 * Runs one command from the command line.
 *
 * @param {string[]} argv The arguments after the script's path.
 */
export const main = ([command, ...args]) => {
  if (command === "next") console.log(next(args));
  else if (command === "prepare") prepare(args[0]);
  else if (command === "notes") console.log(notes(args[0]));
  else if (command === "backport") backport(args[0], args[1]);
  else if (command === "held") {
    try {
      held();
      console.log("No held facts remain.");
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  } else {
    console.error("usage: node .github/scripts/release.mjs next [--version X.Y.Z] [--patch-only] | prepare <version> | notes <version> | backport <version> <ref> | held");
    process.exitCode = 2;
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
