// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The release steps release.yml runs, with no dependencies beyond Node.
 *
 * - `next [--version X.Y.Z] [--patch-only]`: prints the next version. A forced version wins,
 *   and must come after the last release here and not be tagged already; otherwise the
 *   Conventional Commits since the last v* tag decide: a breaking change bumps
 *   major (minor before 1.0), feat bumps minor, anything else patch. `--patch-only` (release/*
 *   branches) never goes past a patch. Prints nothing when there is nothing to release. A
 *   `content:` commit never counts: content goes live without a release (deploy.mjs).
 * - `prepare <version>`: moves CHANGELOG.md's [Unreleased] section to `## [<version>] - <date>`
 *   (written from the commits when [Unreleased] is empty), adds a `### Content` list of the
 *   `content:` commits since the last release, and sets package.json's version.
 * - `notes <version>`: prints that version's CHANGELOG section, for the GitHub release.
 * - `backport <version> <ref>`: copies that version's section from `<ref>`'s CHANGELOG.md (a
 *   release/* branch) into this one, with its link, each where its version belongs (newest
 *   first). A section already there is replaced, so a rerun adds nothing twice.
 * - `open-release <base> [version]`: keeps one `release: vX.Y.Z` pull request current from
 *   release-pr/<base> and starts its required checks, or closes it when there is nothing to release.
 * - `publish <version> <sha>`: tags the merged release and creates its GitHub release; a rerun
 *   keeps what the last run made.
 * - `sync-back <version> <ref>`: opens (or updates) the pull request that carries a release
 *   branch's CHANGELOG section back to main, and starts its required checks. When main already
 *   has the section as it is, there is nothing to carry and no pull request.
 * - `may-release <actor>`: fails unless the actor owns CHANGELOG.md in CODEOWNERS.
 * - `held [--content]`: lists every held fact still in apps/web/src/'s code, each with its file
 *   and line, and fails when there is one. `prepare` runs it first, so a release never tags while
 *   a guess (`⟦…⟧`) or a missing fact (`[confirm …]`) remains in code. With `--content` it lists
 *   the content's instead, which the production deploy refuses (deploy.mjs). PR and dev builds
 *   still show them.
 *
 * With DRY_RUN=true, every step that would push, tag, release, open or edit a pull request or
 * start a workflow prints what it would do instead, along with the notes and tag.
 *
 * Usage: node .github/scripts/release.mjs <command> ...
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CONTENT_TYPE, isContent } from "./content.mjs";
import { addOutput, addSummary } from "./summary.mjs";

const CHANGELOG = "CHANGELOG.md";
const PACKAGE = "package.json";
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;
/** Commit types that make a release on their own, and the CHANGELOG heading for each. */
export const SECTIONS = {
  feat: "Added",
  fix: "Fixed",
  perf: "Changed",
  refactor: "Changed",
  revert: "Changed",
};

/** Where held facts can be: the words and the code that writes words. */
const HELD_ROOTS = ["apps/web/src"];
/** A guess, a missing fact, and the data flags that render as held (a `tbd:` list, `guessed: true`). */
const HELD = /⟦[^⟧\n]*⟧|\[confirm[^\]\n]*\]|^\s*tbd:|^\s*guessed:\s*true\b/g;
/**
 * Code that shows or implements the marks rather than holding a fact says so: on a line, or once
 * anywhere in a file with `held-guard: ignore-file`.
 */
const HELD_IGNORE = "held-guard: ignore";

/** The bot's name and address, which the built-in token's commits carry. */
const BOT_NAME = "github-actions[bot]";
const BOT_EMAIL = "41898282+github-actions[bot]@users.noreply.github.com";
/**
 * Git's identity for every command, not just commits: with none set, git guesses one from the
 * host name for each ref it moves, and that lookup stalls behind the runner's firewall.
 */
const IDENT = {
  GIT_AUTHOR_NAME: BOT_NAME,
  GIT_AUTHOR_EMAIL: BOT_EMAIL,
  GIT_COMMITTER_NAME: BOT_NAME,
  GIT_COMMITTER_EMAIL: BOT_EMAIL,
};

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, { encoding: "utf8", env: { ...process.env, ...IDENT } }).trim();
const repoUrl = () => `https://github.com/${process.env.GITHUB_REPOSITORY || "markurtz/markurtz"}`;

/** The newest version tag (vX.Y.Z or vX.Y.Z-pre) reachable from HEAD, or "" before the first release. */
const lastTag = () => {
  try {
    // The highest version HEAD holds, a release before its own pre-releases, so two tags on one
    // commit always give the same answer.
    return (
      execFileSync(
        "git",
        [
          "-c",
          "versionsort.suffix=-",
          "tag",
          "--merged",
          "HEAD",
          "--list",
          "v*",
          "--sort=-v:refname",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      )
        .split("\n")
        // Only a version, a pre-release included: a tag such as vnext sorts first and is none.
        .find((tag) => SEMVER.test(tag.slice(1))) ?? ""
    );
  } catch {
    return "";
  }
};

/** A footer line: `Token: value`, or the breaking change's own two spellings. */
const FOOTER = /^(BREAKING[ -]CHANGE|[A-Za-z][\w-]*): \S/;

/**
 * Whether a commit's body ends with a `BREAKING CHANGE:` footer. A squash merge's body is the
 * pull request's whole description, so only the footers count: the paragraphs at the body's end
 * that start with a footer line, outside any code block. The words in the prose, or in a
 * code sample, change no version.
 *
 * @param {string} body The commit's body.
 */
const breakingFooter = (body) => {
  const paragraphs = body
    .replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const first = paragraphs.findLastIndex((p) => !FOOTER.test(p)) + 1;
  return paragraphs.slice(first).some((p) => /^BREAKING[ -]CHANGE: /m.test(p));
};

/** The Conventional Commits since `tag`: { type, breaking, subject }. */
const commits = (/** @type {string} */ tag) =>
  git("log", "--format=%s%x1f%b%x1e", tag ? `${tag}..HEAD` : "HEAD")
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject = "", body = ""] = entry.split("\x1f");
      const match = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/.exec(subject);
      return {
        type: match?.[1] ?? "",
        breaking: Boolean(match?.[2]) || breakingFooter(body),
        subject: match?.[3] ?? subject,
      };
    })
    .filter((c) => c.type !== "release");

/** A version's three numbers and its pre-release parts. */
const parts = (/** @type {string} */ version) => {
  const [, major, minor, patch, pre = ""] = SEMVER.exec(version) ?? [];
  return { core: [major, minor, patch].map(Number), pre: pre ? pre.slice(1).split(".") : [] };
};

/**
 * Compares two versions as SemVer does: by their numbers, then a release above its own
 * pre-releases, whose parts compare as numbers where both are, a number below a word.
 *
 * @param {string} a A version, such as 0.5.1 or 0.6.0-rc.1.
 * @param {string} b The other.
 * @returns {number} Below zero when `a` is the older, above when the newer, zero when the same.
 */
const compareSemver = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const [c, d] = [x.core[i] ?? 0, y.core[i] ?? 0];
    if (c !== d) return c - d;
  }
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i] ?? "", y.pre[i] ?? ""];
    const [n, m] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (n && m && Number(p) !== Number(q)) return Number(p) - Number(q);
    if (n !== m) return n ? -1 : 1;
    if (!n && p !== q) return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
};

/**
 * A Conventional Commit, as `commits` reads one.
 *
 * @typedef {{ type: string, breaking: boolean, subject: string }} Commit
 */

/**
 * The commits that count toward a version: every one but content's.
 *
 * @param {Commit[]} found
 */
const releasable = (found) => found.filter((c) => c.type !== CONTENT_TYPE);

const next = (/** @type {string[]} */ args) => {
  const forced = args[args.indexOf("--version") + 1];
  if (args.includes("--version") && forced) {
    if (!SEMVER.test(forced)) throw new Error(`--version ${forced} is not X.Y.Z or X.Y.Z-pre`);
    // Refused here, before a release pull request is made of it: after the merge, publish
    // could only fail, with main already carrying the release commit.
    const last = lastTag();
    if (last && compareSemver(forced, last.slice(1)) <= 0)
      throw new Error(`--version ${forced} does not come after ${last}, the last release here`);
    if (git("tag", "--list", `v${forced}`))
      throw new Error(`--version ${forced} is already tagged (v${forced})`);
    return forced;
  }
  const tag = lastTag();
  const found = releasable(commits(tag));
  const [major = 0, minor = 0, patch = 0] = (tag ? tag.slice(1) : "0.0.0")
    .split(/[.-]/)
    .map(Number);
  let bump = "";
  if (found.some((c) => c.breaking)) bump = major === 0 ? "minor" : "major";
  else if (found.some((c) => c.type === "feat")) bump = "minor";
  else if (found.some((c) => Object.hasOwn(SECTIONS, c.type))) bump = "patch";
  if (bump && args.includes("--patch-only")) bump = "patch";
  if (!bump) return "";
  // After a pre-release, the next release is the version it previewed.
  if (tag.includes("-")) return `${major}.${minor}.${patch}`;
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
};

/** Where the line that starts at `start` ends: its newline, or the text's end on a last line. */
const lineEnd = (/** @type {string} */ text, /** @type {number} */ start) => {
  const at = text.indexOf("\n", start);
  return at < 0 ? text.length : at;
};

/** CHANGELOG.md split around its [Unreleased] section. */
const splitChangelog = (/** @type {string} */ text) => {
  const start = text.indexOf("## [Unreleased]");
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [Unreleased] section`);
  const rest = text.slice(lineEnd(text, start) + 1);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return {
    head: text.slice(0, start),
    body: rest.slice(0, end < 0 ? rest.length : end),
    tail: end < 0 ? "" : rest.slice(end),
  };
};

/**
 * Every held fact in the tracked files under src/: its code, or with `content` its content (the
 * folders content.mjs names), as {@link heldIn} finds them.
 *
 * @param {{ content?: boolean, root?: string }} [options] Content rather than code, and the
 *   repository's root.
 */
const heldFacts = ({ content = false, root = "." } = {}) =>
  heldIn(
    git("-C", root, "ls-files", "-z", "--", ...HELD_ROOTS)
      .split("\0")
      .filter((file) => file && isContent(file) === content),
    root,
  );

/**
 * The held facts in these files, from the repository's root at `root`: one `<file>:<line>: <mark>`
 * each. Skips templates (a path part starting with `_`), READMEs, files it can't read or that
 * aren't text, and code marked `held-guard: ignore`.
 *
 * @param {readonly string[]} files The files, from the repository's root.
 * @param {string} [root] Where the repository's root is.
 * @returns {string[]}
 */
export const heldIn = (files, root = ".") =>
  files
    .filter((file) => !file.split("/").some((part) => part.startsWith("_") || part === "README.md"))
    .flatMap((file) => {
      let text;
      try {
        text = readFileSync(join(root, file), "utf8");
      } catch {
        return [];
      }
      if (text.includes("\0") || text.includes(`${HELD_IGNORE}-file`)) return [];
      return text
        .split("\n")
        .flatMap((line, i) =>
          line.includes(HELD_IGNORE)
            ? []
            : [...line.matchAll(HELD)].map((m) => `${file}:${i + 1}: ${m[0].trim()}`),
        );
    });

/**
 * Fails with every held fact's file and line while any remains in code, or with `content` in
 * content.
 */
const held = ({ content = false } = {}) => {
  const found = heldFacts({ content });
  if (found.length === 0) return;
  const before = content ? "content goes live" : "a release";
  throw new Error(
    `${found.length} held facts remain; fill or remove each before ${before}:\n${found.join("\n")}`,
  );
};

/**
 * The `### Content` list: the subject of each `content:` commit, oldest first, or "" with none.
 *
 * @param {{ type: string, subject: string }[]} found The commits since the last release, newest
 *   first, as `commits` gives them.
 */
const contentNotes = (found) => {
  const lines = found
    .filter((c) => c.type === CONTENT_TYPE)
    .toReversed()
    .map((c) => `- ${c.subject}`);
  return lines.length ? `### Content\n\n${lines.join("\n")}` : "";
};

const prepare = (version = "") => {
  if (!SEMVER.test(version)) throw new Error("prepare needs a version, such as 1.2.3");
  held();
  const tag = lastTag();
  const { head, body, tail } = splitChangelog(readFileSync(CHANGELOG, "utf8"));
  const found = commits(tag);
  let notes = body.trim();
  if (!notes) {
    /** @type {Record<string, string[]>} */
    const groups = {};
    for (const c of releasable(found).filter((x) => Object.hasOwn(SECTIONS, x.type) || x.breaking))
      (groups[SECTIONS[/** @type {keyof typeof SECTIONS} */ (c.type)] ?? "Changed"] ??= []).push(
        `- ${c.breaking ? "**Breaking:** " : ""}${c.subject}`,
      );
    notes = ["Added", "Changed", "Fixed"]
      .filter((h) => groups[h])
      .map((h) => `### ${h}\n\n${(groups[h] ?? []).join("\n")}`)
      .join("\n\n");
  }
  // The content that went live since the last release, below the release's own notes; a
  // hand-written [Unreleased] that already has the section keeps its own.
  const content = /^### Content$/m.test(notes) ? "" : contentNotes(found);
  if (content) notes = notes ? `${notes}\n\n${content}` : content;
  const date = new Date().toISOString().slice(0, 10);
  // A CHANGELOG that has lost its [Unreleased] link gets it back, so the version gets its own.
  const linked = /^\[Unreleased\]: /m.test(tail) ? tail : `[Unreleased]: \n${tail}`;
  const links = linked
    .replace(/^\[Unreleased\]: .*$/m, `[Unreleased]: ${repoUrl()}/compare/v${version}...HEAD`)
    .replace(
      /^(\[Unreleased\]: .*)$/m,
      `$1\n[${version}]: ${tag ? `${repoUrl()}/compare/${tag}...v${version}` : `${repoUrl()}/releases/tag/v${version}`}`,
    );
  writeFileSync(
    CHANGELOG,
    `${head}## [Unreleased]\n\n## [${version}] - ${date}\n\n${notes ? `${notes}\n\n` : ""}${links}`,
  );
  const pkg = JSON.parse(readFileSync(PACKAGE, "utf8"));
  pkg.version = version;
  writeFileSync(PACKAGE, `${JSON.stringify(pkg, null, 2)}\n`);
};

const section = (/** @type {string} */ text, /** @type {string} */ version) => {
  const start = text.indexOf(`## [${version}]`);
  if (start < 0) throw new Error(`${CHANGELOG} has no ## [${version}] section`);
  const rest = text.slice(lineEnd(text, start) + 1);
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m);
  return {
    header: text.slice(start, lineEnd(text, start)),
    body: rest.slice(0, end < 0 ? rest.length : end).trim(),
  };
};

const notes = (/** @type {string} */ version) =>
  section(readFileSync(CHANGELOG, "utf8"), version).body;

/** A link line at the foot of the CHANGELOG, such as `[0.5.1]: https://…`. */
const LINK = /^\[([^\]]+)\]: /;

/**
 * A CHANGELOG's text without one version's section and link, so the section can be put back
 * where it belongs. Text without them comes back as it was.
 */
const withoutVersion = (/** @type {string} */ text, /** @type {string} */ version) => {
  // Plain prefix matches, not patterns built from the command line (CodeQL js/regex-injection).
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start >= 0) {
    const after = lines.findIndex(
      (line, i) => i > start && (line.startsWith("## [") || LINK.test(line)),
    );
    lines.splice(start, (after < 0 ? lines.length : after) - start);
  }
  return lines.filter((line) => !line.startsWith(`[${version}]: `)).join("\n");
};

/**
 * Where a version goes in a list kept newest first: the index of the first line that names an
 * older version, or -1 when none does.
 *
 * @param {string[]} lines The lines.
 * @param {(line: string) => string | undefined} named The version a line names, if any.
 * @param {string} version The version to place.
 */
const firstOlder = (lines, named, version) =>
  lines.findIndex((line) => {
    const other = named(line);
    return other !== undefined && SEMVER.test(other) && compareSemver(other, version) < 0;
  });

const backport = (/** @type {string} */ version, /** @type {string} */ ref) => {
  const theirs = git("show", `${ref}:${CHANGELOG}`);
  const { header, body } = section(theirs, version);
  // A plain prefix match, not a pattern built from the command line (CodeQL js/regex-injection).
  const link = theirs.split("\n").find((line) => line.startsWith(`[${version}]: `));
  // A section already here (a rerun after its pull request merged) is taken out first, so it
  // is written once, where it belongs.
  const mine = withoutVersion(readFileSync(CHANGELOG, "utf8"), version);
  const { head, body: unreleased, tail } = splitChangelog(mine);
  const lines = tail.split("\n");
  const foot = lines.findIndex((line) => LINK.test(line));
  const released = foot < 0 ? lines : lines.slice(0, foot);
  const links = foot < 0 ? [] : lines.slice(foot);
  // Newest first: above the first older release, so a patch on an older line (0.5.1 after
  // 0.6.0 shipped) lands below the newer release, as the CHANGELOG check asks.
  const below = firstOlder(released, (line) => /^## \[([^\]]+)\]/.exec(line)?.[1], version);
  const text = [header, "", body, ""];
  if (below < 0) {
    // Below every release there is: one blank line after the last one's entries.
    while (released.length && released.at(-1) === "") released.pop();
    released.push(...(released.length ? [""] : []), ...text);
  } else released.splice(below, 0, ...text);
  if (link && links.length) {
    const older = firstOlder(links, (line) => LINK.exec(line)?.[1], version);
    const last = links.findLastIndex((line) => LINK.test(line));
    links.splice(older < 0 ? last + 1 : older, 0, link);
  }
  // One blank line around [Unreleased]'s own entries, or just one below it when it has none.
  const kept = unreleased.trim() ? `\n${unreleased.trim()}\n` : "";
  writeFileSync(
    CHANGELOG,
    `${head}## [Unreleased]\n${kept}\n${[...released, ...links].join("\n")}`,
  );
};

/** Where a release PR's body keeps a forced version until it ships; an edited body may use CRLF. */
const FORCED_MARK = /^<!-- release-version: (\S+) -->\r?$/m;
/** The checks a pull request needs before it can merge; a PR the built-in token opens starts none. */
export const REQUIRED = ["pr.yml", "pr-hygiene.yml"];

/** Whether this run only shows what it would do (DRY_RUN=true). */
const dryRun = () => process.env.DRY_RUN === "true";

/**
 * Runs a command and returns what it printed. A command that writes outside the run (`writes`)
 * is printed instead in a dry run, and returns "".
 *
 * @param {string} command The program.
 * @param {string[]} args Its arguments.
 * @param {{ writes?: boolean, env?: Record<string, string> }} [options] Whether it writes, and
 *   extra environment.
 * @returns {string} What it printed, trimmed.
 */
const shell = (command, args, { writes = false, env = {} } = {}) => {
  if (writes && dryRun()) {
    console.log(`dry run, would run: ${[command, ...args].join(" ")}`);
    return "";
  }
  return execFileSync(command, args, {
    encoding: "utf8",
    env: { ...process.env, ...(command === "git" ? IDENT : {}), ...env },
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
};

/**
 * The token as an HTTP header for git, set through the environment so it is in neither the
 * command line nor the remote's address.
 */
const auth = () => ({
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
  GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${process.env.GH_TOKEN ?? ""}`).toString("base64")}`,
});

/** Force-pushes HEAD to a branch on origin. */
const pushBranch = (/** @type {string} */ branch) =>
  shell("git", ["push", "--force", "origin", `HEAD:refs/heads/${branch}`], {
    writes: true,
    env: auth(),
  });

/** Adds a line to the job's summary, when there is one. */
const summary = (/** @type {string} */ line) => addSummary([line]);

/** The open pull request from `head` into `base`: { number, body }, or {} when there is none. */
const openPull = (/** @type {string} */ head, /** @type {string} */ base) =>
  JSON.parse(
    shell("gh", [
      "pr",
      "list",
      "--head",
      head,
      "--base",
      base,
      "--state",
      "open",
      "--json",
      "number,body",
      "--jq",
      "first // {}",
    ]) || "{}",
  );

/**
 * Edits the open pull request, or opens one, and returns its number ("new" for one a dry run
 * would open).
 *
 * @param {{ number?: number, head: string, base: string, title: string, body: string }} pull
 */
const upsertPull = ({ number, head, base, title, body }) => {
  if (number) {
    shell("gh", ["pr", "edit", String(number), "--title", title, "--body", body], { writes: true });
    return String(number);
  }
  // gh prints the new pull request's address, which ends in its number.
  const url = shell(
    "gh",
    ["pr", "create", "--head", head, "--base", base, "--title", title, "--body", body],
    { writes: true },
  );
  return dryRun() ? "new" : (url.split("/").pop() ?? "");
};

/** Starts every required check on a branch, for the pull request given. */
const startChecks = (/** @type {string} */ branch, /** @type {string} */ number) => {
  for (const workflow of REQUIRED)
    shell(
      "gh",
      [
        "workflow",
        "run",
        workflow,
        "--ref",
        branch,
        ...(workflow === "pr-hygiene.yml" ? ["-f", `pr=${number}`] : []),
      ],
      {
        writes: true,
      },
    );
};

/**
 * Whether `actor` is one of CHANGELOG.md's owners in CODEOWNERS (the last line for it wins),
 * matched exactly, since GitHub logins may contain hyphens. A team (`@org/team`) is a name
 * here, never its members: nobody is asked who is in it, so a team alone lets no one release.
 */
const mayRelease = (
  /** @type {string} */ actor,
  codeowners = readFileSync(".github/CODEOWNERS", "utf8"),
) => {
  const owners =
    codeowners
      .split("\n")
      .map((line) => line.replace(/#.*/, "").trim().split(/\s+/))
      .findLast(([path]) => path === "/CHANGELOG.md" || path === "CHANGELOG.md")
      ?.slice(1) ?? [];
  return (
    Boolean(actor) && owners.some((owner) => owner.toLowerCase() === `@${actor}`.toLowerCase())
  );
};

/** The forced version kept in a release PR's body, or "". */
const forcedVersion = (/** @type {string | null | undefined} */ body) =>
  FORCED_MARK.exec(body ?? "")?.[1] ?? "";

/** The most a release PR's notes may run to: GitHub refuses a description over 65,536 characters. */
const NOTES_ROOM = 60_000;

/**
 * A version's notes as a release PR's description can hold them: whole, or cut after the last
 * whole line that fits, with a line saying where the rest is. The CHANGELOG and the GitHub
 * release keep them whole.
 */
const fitted = (/** @type {string} */ text) => {
  if (text.length <= NOTES_ROOM) return text;
  const cut = text.slice(0, text.lastIndexOf("\n", NOTES_ROOM));
  return `${cut}\n\nThese notes are cut here, as they run longer than a pull request's description can hold: CHANGELOG.md in this pull request's files has them whole, and so will the GitHub release.`;
};

/**
 * Keeps one `release: vX.Y.Z` pull request current from release-pr/<base>: works out the next
 * version, writes the CHANGELOG, pushes, opens or edits the PR and starts its checks. Closes the
 * PR when there is nothing to release.
 *
 * @returns {string} The version, or "" when there is nothing to release.
 */
const openRelease = (/** @type {string} */ base, forced = "") => {
  const head = `release-pr/${base}`;
  const open = openPull(head, base);
  const keep = forced || forcedVersion(open.body);
  const version = next([
    ...(keep ? ["--version", keep] : []),
    ...(base.startsWith("release/") ? ["--patch-only"] : []),
  ]);
  if (!version) {
    console.log("Nothing to release since the last tag.");
    if (open.number)
      shell(
        "gh",
        ["pr", "close", String(open.number), "--delete-branch", "--comment", "Nothing to release."],
        { writes: true },
      );
    return "";
  }
  git("switch", "-qC", head);
  prepare(version);
  git("commit", "-qam", `release: v${version}`);
  pushBranch(head);
  const title = `release: v${version}`;
  const body = [
    `Merging this releases v${version}: release.yml tags the merge, creates the GitHub release and deploys the site.`,
    fitted(notes(version)),
    ...(keep ? [`<!-- release-version: ${keep} -->`] : []),
  ].join("\n\n");
  if (dryRun()) console.log(`dry run, the release PR:\n${title}\n\n${body}`);
  const number = upsertPull({ number: open.number, head, base, title, body: `${body}\n` });
  startChecks(head, number);
  summary(`- release PR #${number}: v${version}`);
  // The dry run's next step shows the tag and release this version would get.
  addOutput({ version });
  return version;
};

/**
 * Tags a merged release and creates its GitHub release. Safe to run again: a tag already on the
 * same commit and a release that already exists are kept, and a tag on another commit fails.
 */
const publish = (version = "", sha = "") => {
  if (!SEMVER.test(version) || !sha) throw new Error("publish needs a version and a commit");
  const tag = `v${version}`;
  // An annotated tag has an object of its own: its second line, ending ^{}, names the commit.
  const refs = shell("git", ["ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`], {
    env: auth(),
  })
    .split("\n")
    .filter(Boolean);
  const at = (refs.find((line) => line.endsWith("^{}")) ?? refs[0] ?? "").split(/\s/)[0];
  if (at && at !== sha) throw new Error(`${tag} already tags ${at}, not ${sha}`);
  if (at) console.log(`${tag} already tags ${sha}.`);
  else shell("git", ["push", "origin", `${sha}:refs/tags/${tag}`], { writes: true, env: auth() });
  const text = notes(version);
  if (dryRun()) console.log(`dry run, the release ${tag} at ${sha}:\n\n${text}`);
  let released = false;
  try {
    shell("gh", ["release", "view", tag, "--json", "tagName"]);
    released = true;
  } catch {
    // No release for the tag yet.
  }
  if (released) console.log(`The ${tag} release already exists.`);
  else {
    const file = join(process.env.RUNNER_TEMP || tmpdir(), `notes-${tag}.md`);
    writeFileSync(file, `${text}\n`);
    shell(
      "gh",
      [
        "release",
        "create",
        tag,
        "--verify-tag",
        "--title",
        tag,
        "--notes-file",
        file,
        ...(version.includes("-") ? ["--prerelease"] : []),
      ],
      {
        writes: true,
      },
    );
  }
  summary(`- released ${tag}`);
};

/**
 * Carries a release branch's CHANGELOG section back to main in its own pull request, reusing an
 * open one, and starts its required checks.
 */
const syncBack = (/** @type {string} */ version, /** @type {string} */ ref) => {
  const branch = `release-sync/v${version}`;
  const title = `docs(release): add v${version} to the CHANGELOG`;
  git("switch", "-qC", branch, "origin/main");
  backport(version, `origin/${ref}`);
  // A rerun after the pull request merged: main already has the section, word for word.
  if (!git("status", "--porcelain", "--", CHANGELOG)) {
    console.log(`main's ${CHANGELOG} already has v${version}: nothing to carry back.`);
    summary(`- ${CHANGELOG}: main already has v${version}`);
    return;
  }
  git("commit", "-qam", title);
  pushBranch(branch);
  const number = upsertPull({
    number: openPull(branch, "main").number,
    head: branch,
    base: "main",
    title,
    body: `v${version} shipped from ${ref}; this carries its CHANGELOG section to main.\n`,
  });
  startChecks(branch, number);
  summary(`- CHANGELOG PR #${number} to main`);
};

/**
 * Runs one command from the command line.
 *
 * @param {string[]} argv The arguments after the script's path.
 */
export const main = ([command, ...args]) => {
  // A missing argument reads as none: each command says what it needs, or finds nothing by it.
  const [first = "", second = ""] = args;
  if (command === "next") console.log(next(args));
  else if (command === "prepare") prepare(first);
  else if (command === "notes") console.log(notes(first));
  else if (command === "backport") backport(first, second);
  else if (command === "open-release") openRelease(first, second);
  else if (command === "publish") publish(first, second);
  else if (command === "sync-back") syncBack(first, second);
  else if (command === "may-release") {
    if (!mayRelease(first)) {
      console.error(
        `${first} does not own CHANGELOG.md in .github/CODEOWNERS, so may not cut or force a release`,
      );
      process.exitCode = 1;
    }
  } else if (command === "held") {
    try {
      held({ content: args.includes("--content") });
      console.log("No held facts remain.");
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  } else {
    console.error(
      "usage: node .github/scripts/release.mjs next [--version X.Y.Z] [--patch-only] | prepare <version> | notes <version> | backport <version> <ref> | held [--content] | open-release <base> [version] | publish <version> <sha> | sync-back <version> <ref> | may-release <actor>",
    );
    process.exitCode = 2;
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
