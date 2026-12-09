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
 *
 * Usage: node .github/scripts/release.mjs next|prepare|notes ...
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CHANGELOG = "CHANGELOG.md";
const PACKAGE = "package.json";
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;
/** Commit types that make a release on their own, and the CHANGELOG heading for each. */
const SECTIONS = { feat: "Added", fix: "Fixed", perf: "Changed", refactor: "Changed", revert: "Changed" };

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const repoUrl = () => `https://github.com/${process.env.GITHUB_REPOSITORY || "markurtz/markurtz"}`;

/** The newest v* tag reachable from HEAD, or "" before the first release. */
const lastTag = () => {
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
const commits = (tag) =>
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

const next = (args) => {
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
const splitChangelog = (text) => {
  const start = text.indexOf("## [Unreleased]");
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [Unreleased] section`);
  const bodyStart = text.indexOf("\n", start) + 1;
  const rest = text.slice(bodyStart);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return { head: text.slice(0, start), body: rest.slice(0, end < 0 ? rest.length : end), tail: end < 0 ? "" : rest.slice(end) };
};

const prepare = (version) => {
  if (!SEMVER.test(version ?? "")) throw new Error("prepare needs a version, such as 1.2.3");
  const tag = lastTag();
  const { head, body, tail } = splitChangelog(readFileSync(CHANGELOG, "utf8"));
  let notes = body.trim();
  if (!notes) {
    const groups = {};
    for (const c of commits(tag).filter((c) => c.type in SECTIONS || c.breaking))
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

const section = (text, version) => {
  const start = text.indexOf(`## [${version}]`);
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [${version}] section`);
  const rest = text.slice(text.indexOf("\n", start) + 1);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return { header: text.slice(start, text.indexOf("\n", start)), body: rest.slice(0, end < 0 ? rest.length : end).trim() };
};

const notes = (version) => section(readFileSync(CHANGELOG, "utf8"), version).body;

const backport = (version, ref) => {
  const theirs = git("show", `${ref}:${CHANGELOG}`);
  const { header, body } = section(theirs, version);
  const link = new RegExp(`^\\[${version.replace(/\./g, "\\.")}\\]: .*$`, "m").exec(theirs)?.[0];
  const { head, body: unreleased, tail } = splitChangelog(readFileSync(CHANGELOG, "utf8"));
  const links = link ? tail.replace(/^(\[Unreleased\]: .*)$/m, `$1\n${link}`) : tail;
  writeFileSync(CHANGELOG, `${head}## [Unreleased]\n${unreleased.trimEnd()}\n\n${header}\n\n${body}\n\n${links}`);
};

const [command, ...args] = process.argv.slice(2);
if (command === "next") console.log(next(args));
else if (command === "prepare") prepare(args[0]);
else if (command === "notes") console.log(notes(args[0]));
else if (command === "backport") backport(args[0], args[1]);
else {
  console.error("usage: node .github/scripts/release.mjs next [--version X.Y.Z] [--patch-only] | prepare <version> | notes <version> | backport <version> <ref>");
  process.exitCode = 2;
}
