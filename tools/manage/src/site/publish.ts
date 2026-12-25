// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Publish: puts what Changes lists live. In order, stopping at the first step that fails:
 *
 * 1. fetches the site's main branch, so Changes compares with what's live now;
 * 2. refuses while a check fails on a page it takes (held marks only warn);
 * 3. uploads the staged pictures of the pages it takes to the host, so nothing goes live naming a
 *    file the host lacks;
 * 4. commits the changed content files of the pages it takes, and only those, over main, to a
 *    `content/<day>` branch,
 *    and pushes it. The commit is made with a scratch index of its own: the branch checked out,
 *    git's own index and every other file on this machine are never touched;
 * 5. opens a `content:` pull request from it (or adds to the day's one still open) with
 *    auto-merge, which goes live once its checks pass and it merges.
 *
 * Publish takes every page Changes lists, or the pages chosen: a page goes whole (its page file,
 * its record and its pictures together), and with what it needs that is only here: the settings
 * when it uses a tag or label new in them, a new page when it points at it. A draft with facts
 * still to confirm waits until they are filled in. Every other page stays as it is here, for a
 * later Publish.
 *
 * Its pull request's checks, its merge and the deploy that puts it live are read back for the
 * panel's foot.
 *
 * @module
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { parse } from "yaml";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { isDev, refuseInDev } from "../shared/dev.ts";
import { InputError, type Job } from "../shared/job.ts";
import type { Storage } from "../storage.ts";
import {
  changesOf,
  type ChangesContext,
  type FileChange,
  LIVE,
  liveText,
  type PageChanges,
} from "./changes.ts";
import { type Failed, HELD } from "./checks.ts";
import { pageFileOf, pagesIn, shownAt, stampOf } from "./document.ts";
import { must, RunError } from "./git.ts";
import { type Uploaded, uploadStaged } from "./stage.ts";
import { pathOfFolder } from "@markurtz/media-contract/records";

/** The branch the site goes live from. */
export const MAIN = "main";

/** Where content branches start: `content/2026-12-23`, then `-2`, `-3` for a day's later ones. */
export const BRANCH_PREFIX = "content/";

/** What Publish needs besides Changes'. */
export interface PublishContext extends ChangesContext {
  /** The repository's root, for the pull request template. */
  readonly root: string;
  /** The host the staged copies go to. */
  readonly host: Storage;
  /** The staging folder. */
  readonly staged: string;
  /** The checks of a page folder, as the panel runs them. */
  readonly checks: (folder: string) => readonly Failed[];
  /** Now, for the branch's day. */
  readonly now?: () => Date;
}

/** A check on a page: its folder, and the address that opens it. */
export type PageCheck = Failed & {
  readonly page: string;
  readonly address: string;
  readonly title: string;
};

/** What would go live, and what stands in the way. */
export interface PublishPlan {
  readonly changes: readonly PageChanges[];
  /** Checks that fail on the changed pages: Publish refuses while there is one. */
  readonly failed: readonly PageCheck[];
  /** Held marks on the changed pages: only a warning. */
  readonly warnings: readonly PageCheck[];
  /** Files changed both here and on main since this checkout last took it: Publish waits. */
  readonly clashes: readonly string[];
  /**
   * Files outside the content folder that this checkout's commit holds otherwise than live, from
   * the repository's root: content sent from here would go onto code it wasn't written for, so
   * Publish refuses. Edits not committed are left out, as Publish never sends them.
   */
  readonly code: readonly string[];
  /** Whether Dev is on: Publish goes to main and the public host, so it waits for Dev off. */
  readonly dev: boolean;
  /** What each page needs to go with it, when it is chosen alone. */
  readonly ties: readonly Tie[];
  /** New drafts with facts still to confirm: Publish leaves them here until they are filled in. */
  readonly unfilled: readonly string[];
  /** How many parts differ from live in all, chosen or not. */
  readonly every: number;
}

/**
 * One page that needs another part to go with it: its folder (none for the settings), what it
 * needs, and why.
 */
export interface Tie {
  /** The part that needs another, by folder, or none for the settings. */
  readonly page: string | null;
  /** The part it needs, by folder, or none for the settings. */
  readonly needs: string | null;
  /**
   * Why: it uses a value the settings newly list; it names a new page; it is one half of a page
   * moved; a page goes that it stops naming; the settings drop a value it stops using.
   */
  readonly why: "settings" | "page" | "moved" | "stops" | "drops";
}

/** A part's key in a choice: its folder, or `null` for the settings. */
export const partOf = (p: PageChanges): string | null => p.folder ?? null;

/** Every text a value holds, nested lists and maps read through. */
const textsIn = (v: unknown, out: Set<string> = new Set()): Set<string> => {
  if (typeof v === "string") out.add(v);
  else if (Array.isArray(v)) for (const x of v) textsIn(x, out);
  else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) textsIn(x, out);
  return out;
};

/** The texts of each changed page file as live has it, by file: what a page stops naming. */
export type LiveTexts = ReadonlyMap<string, ReadonlySet<string>>;

/** Reads, from live, the texts of each page file that changed or went. */
export const liveTextsOf = async (
  ctx: ChangesContext,
  changes: readonly PageChanges[],
): Promise<LiveTexts> => {
  const files = changes.flatMap((p) =>
    p.folder === undefined
      ? []
      : p.files.filter((f) => f.how !== "added" && posix.basename(f.file) === "page.yaml"),
  );
  const read = await Promise.all(
    files.map(async (f): Promise<[string, Set<string>]> => {
      const text = await liveText(ctx, f.file);
      try {
        return [f.file, textsIn(text === undefined ? undefined : parse(text))];
      } catch {
        return [f.file, new Set()];
      }
    }),
  );
  return new Map(read);
};

/** Whether a text holds an address whole: not as the start of a longer one (`/x/bed-frame`). */
const holds = (text: string, address: string): boolean => {
  for (let i = text.indexOf(address); i !== -1; i = text.indexOf(address, i + 1)) {
    const next = text[i + address.length];
    if (next === undefined || !/[\w.-]/u.test(next)) return true;
  }
  return false;
};

/** Whether texts name a page: by its folder, or its address with or without the closing slash. */
export const namesPage = (texts: Iterable<string>, folder: string): boolean => {
  if (folder === "") return false;
  const address = shownAt(folder).replace(/\/$/u, "");
  for (const t of texts) if (t === folder || holds(t, address)) return true;
  return false;
};

/** Whether a part's page file came or went as `how` says. */
const pageFile = (p: PageChanges, how: FileChange["how"]): boolean =>
  p.folder !== undefined &&
  p.files.some((f) => f.file === pageFileOf(p.folder as string) && f.how === how);

/** The texts of a page's changed files as they are here. */
const pageTexts = (content: string, p: PageChanges): Set<string> => {
  const out = new Set<string>();
  for (const f of p.files) {
    const file = join(content, f.file);
    if (f.how === "removed" || !existsSync(file)) continue;
    try {
      textsIn(parse(readFileSync(file, "utf8")), out);
    } catch {
      // A file that doesn't read is a failing check already.
    }
  }
  return out;
};

/**
 * What each changed part needs to go with it, so no part goes live half made: a page using a value
 * the settings newly list needs them, and a page naming a new page needs it. A page taken away
 * needs every changed page that stops naming it, and the settings dropping a value need every
 * page that stops using it. A page moved (taken away, and a new one named where it was) goes as
 * one: each half needs the other.
 */
export const tiesOf = (
  content: string,
  changes: readonly PageChanges[],
  live: LiveTexts = new Map(),
): Tie[] => {
  const settings = changes.find((p) => p.folder === undefined);
  const lists = (settings?.files ?? []).flatMap((f) =>
    (f.said ?? []).flatMap((s) => (s.kind === "list" ? [s] : [])),
  );
  const added = new Set(lists.flatMap((s) => s.added));
  const dropped = new Set(lists.flatMap((s) => s.removed));
  const fresh = changes.filter((p) => pageFile(p, "added"));
  const gone = changes.filter((p) => pageFile(p, "removed"));
  const here = new Map(
    changes.flatMap((p) =>
      p.folder === undefined ? [] : [[p.folder, [...pageTexts(content, p)]]],
    ),
  );
  const was = (p: PageChanges): readonly string[] =>
    p.folder === undefined ? [] : [...(live.get(pageFileOf(p.folder)) ?? [])];
  const ties: Tie[] = [];
  for (const p of changes) {
    if (p.folder === undefined) continue;
    const texts = here.get(p.folder) ?? [];
    if (settings && texts.some((t) => added.has(t)))
      ties.push({ page: p.folder, needs: null, why: "settings" });
    if (settings && was(p).some((t) => dropped.has(t)) && !texts.some((t) => dropped.has(t)))
      ties.push({ page: null, needs: p.folder, why: "drops" });
    for (const q of fresh)
      if (q.folder !== p.folder && namesPage(texts, q.folder as string))
        ties.push({ page: p.folder, needs: q.folder as string, why: "page" });
  }
  for (const o of gone) {
    const folder = o.folder as string;
    const stoppers = changes.filter(
      (p) =>
        p.folder !== undefined &&
        p.folder !== folder &&
        namesPage(was(p), folder) &&
        !namesPage(here.get(p.folder) ?? [], folder),
    );
    for (const p of stoppers) ties.push({ page: folder, needs: p.folder as string, why: "stops" });
    // A page that stops naming the old one and names a new one in its place: the page moved.
    for (const n of fresh)
      if (stoppers.some((p) => namesPage(here.get(p.folder as string) ?? [], n.folder as string)))
        ties.push(
          { page: folder, needs: n.folder as string, why: "moved" },
          { page: n.folder as string, needs: folder, why: "moved" },
        );
  }
  return ties;
};

/** Whether a page is a draft with facts still to confirm, held marks in its page file. */
const unfilledDraft = (content: string, p: PageChanges): boolean => {
  if (!p.folder) return false;
  const file = join(content, p.folder, "page.yaml");
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  return /^draft:\s*true\b/m.test(text) && new RegExp(HELD.source, "m").test(text);
};

/** Each chosen part and every part it needs, followed through. */
export const withTies = (
  chosen: Iterable<string | null>,
  ties: readonly Tie[],
): Set<string | null> => {
  const out = new Set(chosen);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of ties)
      if (out.has(t.page) && !out.has(t.needs)) {
        out.add(t.needs);
        grew = true;
      }
  }
  return out;
};

/** The files outside the content folder that this checkout's commit holds otherwise than live. */
const codeDiffers = async (ctx: ChangesContext): Promise<string[]> => {
  const out = await must(ctx.run, "git", [
    "diff",
    "--name-only",
    LIVE,
    "HEAD",
    "--",
    ":(top)",
    `:(top,exclude)${ctx.prefix}`,
  ]);
  return out.split("\n").filter(Boolean);
};

/** A file as Changes listed it: Publish sends these, at these versions, or nothing. */
export interface Listed {
  readonly file: string;
  readonly stamp?: string | undefined;
}

/** What Publish did. */
export interface Published {
  readonly branch: string;
  readonly number: number;
  readonly url: string;
  /** Its title, and the pages it took (their folders; Settings is none). */
  readonly title: string;
  readonly folders: readonly string[];
  /** Whether it opened the pull request, or added to the day's one still open. */
  readonly opened: boolean;
  /** Why auto-merge wasn't turned on, when it wasn't: the pull request waits to be merged by hand. */
  readonly unmerged?: string;
  /** Why the open pull request's title and list of pages weren't written again, when they weren't. */
  readonly unnamed?: string;
  /** Each file's version as sent, by its path from the root, so main's copy reads as this one's. */
  readonly blobs: Readonly<Record<string, string>>;
  readonly uploaded: Uploaded;
  /** The files it committed, from the repository's root. */
  readonly files: readonly string[];
}

/**
 * The checks of every changed page, failing and warning apart. Every page is checked when the
 * settings changed, or a page came or went (another may point at it).
 */
export const planPublish = async (
  ctx: PublishContext,
  all: () => readonly string[],
  chosen?: ReadonlySet<string | null>,
) => {
  const whole = await changesOf(ctx);
  const ties = tiesOf(ctx.content, whole, await liveTextsOf(ctx, whole));
  const unfilled = whole.flatMap((p) =>
    p.folder !== undefined && unfilledDraft(ctx.content, p) ? [p.folder] : [],
  );
  const changes = chosen ? whole.filter((p) => chosen.has(partOf(p))) : whole;
  const code = await codeDiffers(ctx);
  const every = changes.some(
    (p) =>
      p.folder === undefined ||
      p.files.some((f) => posix.basename(f.file) === "page.yaml" && f.how !== "changed"),
  );
  const pages = every
    ? all()
    : changes.flatMap((p) =>
        p.folder !== undefined && p.files.some((f) => f.how !== "removed") ? [p.folder] : [],
      );
  const titles = new Map(pagesIn(ctx.content).map((p) => [p.address, p.title]));
  const found = pages.flatMap((folder) => {
    const address = shownAt(folder);
    const title = titles.get(address) ?? address;
    return ctx
      .checks(folder)
      .map((f): PageCheck => Object.assign({}, f, { page: folder, address, title }));
  });
  return {
    changes,
    failed: found.filter((f) => !f.warn),
    // A draft that stays here until it is filled in says so under Fill in first, not as held.
    warnings: found.filter((f) => f.warn && !unfilled.includes(f.page)),
    clashes: changes.flatMap((p) => p.files.filter((f) => f.clash).map((f) => f.file)),
    code,
    dev: isDev(),
    ties,
    unfilled,
    every: whole.length,
  } satisfies PublishPlan;
};

/** A day as the branch names it: `2026-12-23`, in this machine's time. */
const dayOf = (at: Date): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/** How long a pull request's title may grow before its names are cut. */
const TITLE_MAX = 72;

/** What happened to a page: added when its page.yaml came, removed when it went. */
const verbOf = (p: PageChanges): string => {
  const doc = p.files.find((f) => posix.basename(f.file) === "page.yaml");
  return doc?.how === "added" ? "add" : doc?.how === "removed" ? "remove" : "update";
};

/**
 * The pull request's title: `content: update Antarctica`, `… Antarctica and Home`, `… and 3 more
 * pages`; `add` or `remove` when every page came or went; a long name cut short.
 */
export const titleOf = (changes: readonly PageChanges[]): string => {
  const verbs = new Set(changes.map(verbOf));
  const verb = verbs.size === 1 ? ([...verbs][0] as string) : "update";
  const names = changes.map((p) => p.title);
  const shown =
    names.length <= 2
      ? names.join(" and ")
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more ${names.length - 2 === 1 ? "page" : "pages"}`;
  const title = `content: ${verb} ${shown}`;
  return title.length <= TITLE_MAX ? title : `${title.slice(0, TITLE_MAX - 1).trimEnd()}…`;
};

/** Each changed page as a line of the pull request: its title, address and files. */
const linesOf = (changes: readonly PageChanges[]): string[] =>
  changes.map(
    (p) =>
      `- ${p.title}${p.address ? ` (${p.address})` : ""}: ${p.files.map((f) => `${posix.basename(f.file)} ${f.how}`).join(", ")}`,
  );

/**
 * The pull request's body: the repository's template, its Description filled in with the pages and
 * Content ticked under Type of Change. Every other box stays as the template has it, the Use of
 * AI ones too: those are Mark's to tick on the pull request.
 */
export const bodyOf = (root: string, changes: readonly PageChanges[]): string =>
  templated(root, `Published from the Site manager.\n\n${linesOf(changes).join("\n")}`);

/** The repository's pull request template with its description written and Content ticked. */
const templated = (root: string, said: string): string => {
  const file = join(root, ".github", "PULL_REQUEST_TEMPLATE.md");
  if (!existsSync(file)) return `## Description\n\n${said}\n`;
  return readFileSync(file, "utf8")
    .replace(/(## Description\s*\n\s*\n)-[ \t]*\n/, `$1${said}\n`)
    .replace(/- \[ \] (Content\b)/, "- [x] $1");
};

/** A remote branch's commit, or undefined when it has none. */
const remoteHead = async (ctx: PublishContext, branch: string): Promise<string | undefined> => {
  const out = await must(ctx.run, "git", [
    "ls-remote",
    "--heads",
    "origin",
    `refs/heads/${branch}`,
  ]);
  return out.split(/\s/)[0] || undefined;
};

/** The pull request a branch has, of any state, if any: its newest. */
const prFrom = async (
  ctx: PublishContext,
  branch: string,
): Promise<{ number: number; url: string; state: string } | undefined> => {
  const out = await must(ctx.run, "gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--base",
    MAIN,
    "--state",
    "all",
    "--json",
    "number,url,state",
    "--limit",
    "1",
  ]);
  const [pr] = JSON.parse(out || "[]") as { number: number; url: string; state: string }[];
  return pr;
};

/**
 * The day's branch to publish to: the first `content/<day>` with no branch, with a pull request
 * still open (which this publish adds to), or with none at all (one whose pull request couldn't be
 * opened: it gets one now), and its open pull request.
 */
const branchFor = async (ctx: PublishContext) => {
  const day = dayOf((ctx.now ?? (() => new Date()))());
  for (let n = 1; ; n++) {
    const branch = `${BRANCH_PREFIX}${day}${n === 1 ? "" : `-${n}`}`;
    // oxlint-disable-next-line no-await-in-loop -- the day's branches, in turn, until a free one
    const head = await remoteHead(ctx, branch);
    if (!head) return { branch, head: undefined, pr: undefined };
    // oxlint-disable-next-line no-await-in-loop -- as above
    const pr = await prFrom(ctx, branch);
    if (!pr) return { branch, head, pr: undefined };
    if (pr.state === "OPEN") return { branch, head, pr: { number: pr.number, url: pr.url } };
  }
};

/** A file as a commit takes it: gone, or at a version git holds already or as it is here. */
interface Sent {
  readonly path: string;
  readonly gone: boolean;
  readonly blob?: string;
}

/**
 * A commit of main with the changed content files as they are here, made with a scratch index.
 *
 * @param files What this Publish sends, after what the day's open pull request holds already
 *   (`carried`), so a file both name goes as it is now.
 * @param parents Its parents: main, and the day's branch when it adds to it.
 * @returns The commit, its tree and each file's blob; no commit when it would change nothing on
 *   main.
 */
const commitOf = async (
  ctx: PublishContext,
  base: string,
  files: readonly Sent[],
  message: string,
  parents: readonly string[],
): Promise<{ commit?: string; tree: string; blobs: Record<string, string> }> => {
  const dir = mkdtempSync(join(tmpdir(), "manage-publish-"));
  const blobs: Record<string, string> = {};
  const env = { GIT_INDEX_FILE: join(dir, "index") };
  try {
    await must(ctx.run, "git", ["read-tree", base], { env });
    for (const f of files)
      if (f.gone)
        // oxlint-disable-next-line no-await-in-loop -- one file at a time into the scratch index
        await must(ctx.run, "git", ["update-index", "--force-remove", "--", f.path], { env });
      else {
        // A version git has already, or the file as it is here.
        const blob =
          f.blob ??
          // oxlint-disable-next-line no-await-in-loop -- as above
          (await must(ctx.run, "git", ["hash-object", "-w", "--", f.path])).trim();
        blobs[f.path] = blob;
        // Content files are never executable: each goes in as a plain file.
        // oxlint-disable-next-line no-await-in-loop -- as above
        await must(
          ctx.run,
          "git",
          ["update-index", "--add", "--cacheinfo", `100644,${blob},${f.path}`],
          { env },
        );
      }
    const tree = (await must(ctx.run, "git", ["write-tree"], { env })).trim();
    const was = (await must(ctx.run, "git", ["rev-parse", `${base}^{tree}`])).trim();
    if (tree === was) return { tree, blobs };
    const args = ["commit-tree", tree, ...parents.flatMap((p) => ["-p", p]), "-F", "-"];
    return { commit: (await must(ctx.run, "git", args, { input: message })).trim(), tree, blobs };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** A file that is no longer the version Publish checked. */
const moved = (file: string): InputError =>
  new InputError(
    `${file} changed while Publish was checking it: look at Changes again, then Publish`,
  );

/**
 * The files this Publish sends, each pinned at the version Changes showed: written into git now,
 * before anything is uploaded, so an edit made while the pictures go up waits for the next
 * Publish and never goes unchecked.
 *
 * @throws InputError when a file is no longer the version the checks ran on.
 */
const pinned = async (ctx: PublishContext, plan: PublishPlan): Promise<Sent[]> => {
  const sent: Sent[] = [];
  for (const f of plan.changes.flatMap((p) => p.files)) {
    const path = posix.join(ctx.prefix, f.file);
    if (f.how === "removed") {
      if (existsSync(join(ctx.content, f.file))) throw moved(f.file);
      sent.push({ path, gone: true });
      continue;
    }
    if (!existsSync(join(ctx.content, f.file))) throw moved(f.file);
    // oxlint-disable-next-line no-await-in-loop -- one file at a time
    const blob = (await must(ctx.run, "git", ["hash-object", "-w", "--", path])).trim();
    // oxlint-disable-next-line no-await-in-loop -- as above
    const text = await must(ctx.run, "git", ["cat-file", "blob", blob]);
    if (stampOf(text) !== f.stamp) throw moved(f.file);
    sent.push({ path, gone: false, blob });
  }
  return sent;
};

/**
 * What the day's open pull request holds that this Publish doesn't send: the files its branch
 * changed from where it left main, at its versions, so a page published earlier in the day stays
 * in the pull request. A file put back here as live has it since (it no longer differs from live)
 * is left out, so it leaves the pull request too.
 *
 * @param differs Every file that differs from live here, from the content folder.
 */
const carriedOn = async (
  ctx: PublishContext,
  base: string,
  head: string,
  sent: readonly Sent[],
  differs: ReadonlySet<string>,
): Promise<Sent[]> => {
  // Without where the pull request left main, what it holds can't be told: nothing is sent,
  // since a commit made without it would take the earlier pages out.
  const met = await must(ctx.run, "git", ["merge-base", head, base]).catch((e: unknown) => {
    throw new RunError(
      `couldn't tell what today's pull request holds already: ${(e as Error).message}`,
    );
  });
  const from = met.trim();
  const out = await must(ctx.run, "git", [
    "diff",
    "--name-status",
    "--no-renames",
    "-z",
    from,
    head,
    "--",
    ctx.prefix,
  ]);
  const parts = out.split("\0").filter(Boolean);
  const mine = new Set(sent.map((f) => f.path));
  const carried: Sent[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [how, path] = [parts[i] as string, parts[i + 1] as string];
    if (mine.has(path) || !differs.has(path.slice(ctx.prefix.length + 1))) continue;
    if (how === "D") carried.push({ path, gone: true });
    else
      carried.push({
        path,
        gone: false,
        // oxlint-disable-next-line no-await-in-loop -- one file at a time
        blob: (await must(ctx.run, "git", ["rev-parse", `${head}:${path}`])).trim(),
      });
  }
  if (!carried.length) return carried;
  // A file main changed since the pull request left it would go back to the pull request's older
  // words, with no clash shown: it goes only as it is here, with its page chosen.
  const since = await must(ctx.run, "git", [
    "diff",
    "--name-only",
    "-z",
    from,
    base,
    "--",
    ...carried.map((f) => f.path),
  ]);
  const [first, ...more] = since
    .split("\0")
    .filter(Boolean)
    .map((f) => f.slice(ctx.prefix.length + 1));
  if (first !== undefined)
    throw new InputError(
      `${first}${more.length ? ` and ${more.length} more` : ""} went into today's pull request earlier, and main changed ${more.length ? "them" : "it"} since: publish ${more.length ? "their pages" : "its page"} too, so ${more.length ? "they go" : "it goes"} as ${more.length ? "they are" : "it is"} here`,
    );
  return carried;
};

/**
 * The pages a pull request holds once this Publish joins it: those sent now, then the earlier
 * ones it keeps, each with the files of it the pull request carries.
 */
const pagesWith = (
  ctx: PublishContext,
  now: readonly PageChanges[],
  whole: readonly PageChanges[],
  carried: readonly Sent[],
): PageChanges[] => {
  const kept = new Set(carried.map((f) => f.path.slice(ctx.prefix.length + 1)));
  const sent = new Set(now.map(partOf));
  const earlier = whole.flatMap((p) => {
    const files = p.files.filter((f) => kept.has(f.file));
    return files.length && !sent.has(partOf(p)) ? [{ ...p, files }] : [];
  });
  return [...now, ...earlier];
};

/** The open pull request's title and description, written again for every page it holds now. */
const retitle = async (
  ctx: PublishContext,
  number: number,
  pages: readonly PageChanges[],
): Promise<void> => {
  const read = await must(ctx.run, "gh", ["pr", "view", String(number), "--json", "body"]);
  const was = (JSON.parse(read || "{}") as { body?: string }).body ?? "";
  // Only the list of pages changes: every box ticked on the pull request stays ticked.
  const listed = /(Published from the Site manager\.\r?\n\r?\n)(?:- .*(?:\r?\n|$))+/;
  const body = listed.test(was)
    ? was.replace(listed, (_, lead: string) => `${lead}${linesOf(pages).join("\n")}\n`)
    : undefined;
  await must(
    ctx.run,
    "gh",
    [
      "pr",
      "edit",
      String(number),
      "--title",
      titleOf(pages),
      ...(body === undefined ? [] : ["--body-file", "-"]),
    ],
    body === undefined ? {} : { input: body },
  );
};

/**
 * The parts a Publish takes: those with a file listed, or, with none listed, every part but the
 * drafts still to fill in (and what needs them).
 */
const choiceOf = async (
  ctx: PublishContext,
  listed: readonly Listed[] | undefined,
): Promise<Set<string | null>> => {
  const whole = await changesOf(ctx);
  if (listed) {
    const named = new Set(listed.map((f) => f.file));
    const known = new Set(whole.flatMap((p) => p.files.map((f) => f.file)));
    if (named.size === 0 || [...named].some((f) => !known.has(f)))
      throw new InputError("Changes moved since you looked: look at them again, then Publish");
    return new Set(whole.filter((p) => p.files.some((f) => named.has(f.file))).map(partOf));
  }
  const unfilled = new Set(whole.filter((p) => unfilledDraft(ctx.content, p)).map(partOf));
  const ties = tiesOf(ctx.content, whole, await liveTextsOf(ctx, whole));
  return new Set(
    whole.map(partOf).filter((part) => ![...withTies([part], ties)].some((x) => unfilled.has(x))),
  );
};

/**
 * Publishes what Changes lists, or the pages of it chosen.
 *
 * @throws InputError when nothing differs from live or a check fails; RunError when git or gh
 *   can't do a step (no network, not signed in, a push refused), naming it. Nothing after the
 *   failed step runs; a failed upload leaves the rest staged.
 */
export const publish = async (
  ctx: PublishContext,
  all: () => readonly string[],
  job: Job = {},
  listed?: readonly Listed[],
): Promise<Published> => {
  refuseInDev("publishing");
  const step = (name: string): void => job.progress?.(0, 0, name);
  step("Fetching main");
  await must(ctx.run, "git", ["fetch", "--quiet", "origin", MAIN]).catch((e: unknown) => {
    throw new RunError(`couldn't reach GitHub to fetch ${MAIN}: ${(e as Error).message}`);
  });
  const chosen = await choiceOf(ctx, listed);
  const plan = await planPublish(ctx, all, chosen);
  if (plan.changes.length === 0) throw new InputError("nothing differs from what's live");
  if (plan.code.length)
    throw new InputError(
      `this checkout's code differs from what's live (${plan.code.length === 1 ? plan.code[0] : `${plan.code[0]} and ${plan.code.length - 1} more`}): press "Bring this copy up to date", or Publish from a checkout of main with only content changed`,
    );
  if (plan.clashes.length)
    throw new InputError(
      `main changed ${plan.clashes.join(", ")} too since this checkout last took it: press "Bring this copy up to date", then Publish again`,
    );
  // Exactly what Changes showed of the pages chosen, at the versions it showed, or nothing.
  const now = plan.changes.flatMap((p) => p.files.map((f) => `${f.file} ${f.stamp ?? ""}`));
  if (
    listed &&
    listed
      .map((f) => `${f.file} ${f.stamp ?? ""}`)
      .toSorted()
      .join("\n") !== now.toSorted().join("\n")
  )
    throw new InputError("Changes moved since you looked: look at them again, then Publish");
  const titles = new Map(pagesIn(ctx.content).map((p) => [p.address, p.title]));
  const titled = (folder: string | null): string =>
    folder === null ? "the site's settings" : (titles.get(shownAt(folder)) ?? shownAt(folder));
  const short = [...withTies(chosen, plan.ties)].filter((part) => !chosen.has(part));
  if (short.length)
    throw new InputError(
      `${short.map(titled).join(" and ")} must go too: a page you chose needs ${short.length === 1 ? "it" : "them"}`,
    );
  const unfilled = plan.unfilled.filter((f) => chosen.has(f));
  if (unfilled.length)
    throw new InputError(
      `fill in ${unfilled.map(titled).join(" and ")} first: ${unfilled.length === 1 ? "it is a draft" : "they are drafts"} with facts still to confirm`,
    );
  if (plan.failed.length)
    throw new InputError(
      `fix ${plan.failed.length === 1 ? "this check" : `these ${plan.failed.length} checks`} first: ${plan.failed.map((f) => `${f.title}: ${f.message}`).join("; ")}`,
    );
  step("Checking gh");
  await must(ctx.run, "gh", ["auth", "status"]).catch(() => {
    throw new RunError("gh isn't signed in to GitHub here: run gh auth login, then Publish again");
  });
  // Each file as the checks read it, kept in git before the upload: what is committed is that.
  const sent = await pinned(ctx, plan);
  const whole = plan.changes.length === plan.every;
  const uploaded = await uploadStaged(
    ctx.staged,
    ctx.host,
    undefined,
    job,
    whole
      ? undefined
      : new Set(
          plan.changes.flatMap((p) => (p.folder === undefined ? [] : [pathOfFolder(p.folder)])),
        ),
  );
  // From here a step that fails leaves what it did: the pictures on the host, a pushed branch. A
  // second Publish picks up from it (the branch is found and given its pull request), so it says so.
  try {
    return await commitAndOpen(ctx, plan, sent, uploaded, job);
  } catch (error) {
    // Every step here throws an error of its own or git's, with words to show; said further.
    if (uploaded.sent.length)
      (error as Error).message += ". The pictures sent are on the host; Publish again to finish";
    throw error;
  }
};

/** Publish's steps after the upload: the commit, its push, and its pull request. */
const commitAndOpen = async (
  ctx: PublishContext,
  plan: PublishPlan,
  files: readonly Sent[],
  uploaded: Uploaded,
  job: Job,
): Promise<Published> => {
  const step = (name: string): void => job.progress?.(0, 0, name);
  const base = (await must(ctx.run, "git", ["rev-parse", `${LIVE}^{commit}`])).trim();
  step("Committing");
  const { branch, head, pr } = await branchFor(ctx);
  // Adding to the day's open pull request: its commit stays below, main beside it, and the pages
  // it holds already stay in it.
  if (head) await must(ctx.run, "git", ["fetch", "--quiet", "origin", `refs/heads/${branch}`]);
  const whole = head ? await changesOf(ctx) : [];
  const carried = head
    ? await carriedOn(
        ctx,
        base,
        head,
        files,
        new Set(whole.flatMap((p) => p.files.map((f) => f.file))),
      )
    : [];
  const pages = pagesWith(ctx, plan.changes, whole, carried);
  const title = titleOf(pages);
  const { commit, tree, blobs } = await commitOf(
    ctx,
    base,
    [...carried, ...files],
    `${titleOf(plan.changes)}\n\n${linesOf(plan.changes).join("\n")}\n`,
    head ? [head, base] : [base],
  );
  if (!commit) throw new InputError("nothing differs from what's live");
  // Published already, and nothing new since: the pull request carries it.
  if (head && pr && (await must(ctx.run, "git", ["rev-parse", `${head}^{tree}`])).trim() === tree)
    throw new InputError(`this is on its way already, in pull request #${pr.number}`);
  step("Pushing");
  await must(ctx.run, "git", ["push", "--quiet", "origin", `${commit}:refs/heads/${branch}`]);
  let opened = pr;
  let unnamed: string | undefined;
  if (!opened) {
    const out = await must(
      ctx.run,
      "gh",
      ["pr", "create", "--base", MAIN, "--head", branch, "--title", title, "--body-file", "-"],
      { input: bodyOf(ctx.root, pages) },
    );
    const url = out.trim().split("\n").at(-1) as string;
    const number = /\/pull\/(\d+)$/.exec(url)?.[1];
    if (!number) throw new RunError(`gh pr create named no pull request: ${url}`);
    opened = { url, number: Number(number) };
  } else
    // The pull request names every page it holds now. One that can't be renamed still carries
    // them, and that is said with the result.
    unnamed = await retitle(ctx, opened.number, pages).then(
      () => undefined,
      (e: Error) => e.message,
    );
  // Refused auto-merge (switched off, or nothing to wait for) leaves the pull request open.
  const unmerged = await must(ctx.run, "gh", [
    "pr",
    "merge",
    String(opened.number),
    "--auto",
    "--squash",
  ]).then(
    () => undefined,
    (e: Error) => e.message,
  );
  return {
    branch,
    number: opened.number,
    url: opened.url,
    title,
    folders: plan.changes.flatMap((p) => (p.folder === undefined ? [] : [p.folder])),
    opened: pr === undefined,
    ...(unmerged ? { unmerged } : {}),
    ...(unnamed ? { unnamed } : {}),
    blobs,
    uploaded,
    files: files.map((f) => f.path),
  };
};

/** A Publish taken back: the pull request that puts its files back as they were before it. */
export interface TookBack {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  /** The page folders it puts back. */
  readonly folders: readonly string[];
}

/**
 * The branch a take back goes on: the first `content/take-back-<n>` with no branch yet. One whose
 * pull request is open says it is on its way; one taken back and closed before is left as it is.
 */
const takeBackBranch = async (ctx: PublishContext, number: number): Promise<string> => {
  for (let n = 1; ; n++) {
    const branch = `${BRANCH_PREFIX}take-back-${number}${n === 1 ? "" : `-${n}`}`;
    // oxlint-disable-next-line no-await-in-loop -- the branches in turn, until a free one
    if (!(await remoteHead(ctx, branch))) return branch;
    // oxlint-disable-next-line no-await-in-loop -- as above
    const pr = await prFrom(ctx, branch);
    if (pr?.state === "OPEN")
      throw new InputError(`this is on its way already, in pull request #${pr.number}`);
  }
};

/** What a take back would do, before anything is sent: each file put back, or taken out. */
export interface TakeBackPlan {
  readonly number: number;
  readonly title: string;
  /** Each file's path in the content folder, and whether the pull request added it. */
  readonly files: readonly { readonly file: string; readonly added: boolean }[];
}

/**
 * Reads what taking back pull request `number` would put back, sending nothing: refused, as the
 * take back itself is, unless it went live and main changed none of its files since.
 */
export const takeBackPlan = async (ctx: PublishContext, number: number): Promise<TakeBackPlan> => {
  const { title, changed } = await takeBackRead(ctx, number);
  return {
    number,
    title,
    files: changed.map((f) => ({ file: posix.relative(ctx.prefix, f.path), added: f.added })),
  };
};

/** What a take back reads first: the pull request's title, its merge, and the files it changed. */
interface TakeBackRead {
  readonly title: string;
  readonly merged: string;
  readonly changed: readonly { readonly added: boolean; readonly path: string }[];
}

/** Reads a take back's pull request and files, refusing what can't be taken back. */
const takeBackRead = async (ctx: PublishContext, number: number): Promise<TakeBackRead> => {
  refuseInDev("taking back a Publish");
  await must(ctx.run, "git", ["fetch", "--quiet", "origin", MAIN]).catch((e: unknown) => {
    throw new RunError(`couldn't reach GitHub to fetch ${MAIN}: ${(e as Error).message}`);
  });
  const pr = JSON.parse(
    await must(ctx.run, "gh", ["pr", "view", String(number), "--json", "state,title,mergeCommit"]),
  ) as { state: string; title: string; mergeCommit?: { oid: string } | null };
  const merged = pr.mergeCommit?.oid;
  if (pr.state !== "MERGED" || !merged)
    throw new InputError(`pull request #${number} isn't live: close it on GitHub instead`);
  const changed = (
    await must(ctx.run, "git", [
      "diff",
      "--name-status",
      "--no-renames",
      `${merged}^`,
      merged,
      "--",
      ctx.prefix,
    ])
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [how = "", path = ""] = l.split("\t");
      return { added: how === "A", path };
    });
  if (changed.length === 0) throw new InputError(`pull request #${number} changed no page`);
  const since = (
    await must(ctx.run, "git", [
      "diff",
      "--name-only",
      merged,
      LIVE,
      "--",
      ...changed.map((f) => f.path),
    ])
  )
    .split("\n")
    .filter(Boolean);
  if (since.length)
    throw new InputError(
      `${since.map((f) => posix.relative(ctx.prefix, f)).join(", ")} changed on main since: take ${since.length === 1 ? "it" : "them"} back by hand`,
    );
  return { title: pr.title, merged, changed };
};

/**
 * Takes back a Publish that went live: a pull request over main that puts each content file it
 * changed back as it was before it, made with a scratch index (this copy's files stay as they
 * are). It is left for Mark to merge.
 *
 * @throws InputError when the pull request isn't live, changed no content, or main changed one of
 *   its files since (taking it back would undo that too); RunError when git or gh can't.
 */
export const takeBack = async (ctx: PublishContext, number: number): Promise<TookBack> => {
  const { title: prTitle, merged, changed } = await takeBackRead(ctx, number);
  const files = await Promise.all(
    changed.map(async (f) =>
      f.added
        ? { path: f.path, gone: true }
        : {
            path: f.path,
            gone: false,
            blob: (await must(ctx.run, "git", ["rev-parse", `${merged}^:${f.path}`])).trim(),
          },
    ),
  );
  const whole = `Take back: ${prTitle}`;
  const title = whole.length <= TITLE_MAX ? whole : `${whole.slice(0, TITLE_MAX - 1).trimEnd()}…`;
  const branch = await takeBackBranch(ctx, number);
  const base = (await must(ctx.run, "git", ["rev-parse", `${LIVE}^{commit}`])).trim();
  const named = changed.map((f) => `- ${posix.relative(ctx.prefix, f.path)}`).join("\n");
  // Main has each file as the pull request left it, so putting them back always changes it.
  const { commit } = await commitOf(ctx, base, files, `${title}\n\n${named}\n`, [base]);
  await must(ctx.run, "git", [
    "push",
    "--quiet",
    "origin",
    `${commit as string}:refs/heads/${branch}`,
  ]);
  const out = await must(
    ctx.run,
    "gh",
    ["pr", "create", "--base", MAIN, "--head", branch, "--title", title, "--body-file", "-"],
    {
      input: templated(
        ctx.root,
        `Takes back #${number} from the Site manager: these files go back as they were before it.\n\n${named}`,
      ),
    },
  );
  const url = out.trim().split("\n").at(-1) as string;
  const opened = /\/pull\/(\d+)$/.exec(url)?.[1];
  if (!opened) throw new RunError(`gh pr create named no pull request: ${url}`);
  const folders = [
    ...new Set(
      changed.flatMap((f) => {
        const dir = posix.dirname(posix.relative(ctx.prefix, f.path));
        return dir === "." ? [] : [dir];
      }),
    ),
  ];
  return { number: Number(opened), url, title, folders };
};

/** Where a published pull request stands, for the panel's foot. */
export type Standing =
  | { readonly state: "checking"; readonly passed: number; readonly running: number }
  | { readonly state: "failed"; readonly failed: readonly string[] }
  | { readonly state: "merged"; readonly live: boolean }
  | { readonly state: "closed" };

/** Production's GitHub environment, whose deploys note the content they put live. */
const PRODUCTION = "cloudflare-production";

/** The commit a deploy's note says it put live: `Live content <sha>`. */
const NOTED = /^Live content ([0-9a-f]{7,40})$/;

/**
 * Whether a production deploy put this commit's content live: one noting it, or a later commit
 * that holds it (two merges close together deploy once, with the later).
 */
const liveOf = async (ctx: PublishContext, sha: string): Promise<boolean> => {
  const api = "repos/{owner}/{repo}";
  const list = JSON.parse(
    await must(ctx.run, "gh", ["api", `${api}/deployments?environment=${PRODUCTION}&per_page=10`]),
  ) as { id: number }[];
  for (const d of list) {
    // The newest deploys in turn, stopping at the one that put it live.
    // oxlint-disable-next-line no-await-in-loop -- as above
    const said = await must(ctx.run, "gh", [
      "api",
      `${api}/deployments/${d.id}/statuses?per_page=20`,
    ]);
    const noted = (JSON.parse(said) as { description?: string }[]).flatMap(
      (st) => NOTED.exec(st.description ?? "")?.[1] ?? [],
    );
    if (noted.includes(sha)) return true;
    for (const n of noted) {
      // oxlint-disable-next-line no-await-in-loop -- as above
      const compared = await must(ctx.run, "gh", ["api", `${api}/compare/${sha}...${n}`]);
      const { status } = JSON.parse(compared) as { status?: string };
      if (status === "ahead" || status === "identical") return true;
    }
  }
  return false;
};

/** Where a published pull request stands: its checks, its merge, and whether it is live. */
export const standingOf = async (ctx: PublishContext, number: number): Promise<Standing> => {
  const view = JSON.parse(
    await must(ctx.run, "gh", [
      "pr",
      "view",
      String(number),
      "--json",
      "state,mergeCommit,statusCheckRollup",
    ]),
  ) as {
    state: "OPEN" | "MERGED" | "CLOSED";
    mergeCommit?: { oid: string } | null;
    statusCheckRollup?: {
      name?: string;
      context?: string;
      conclusion?: string;
      state?: string;
      status?: string;
    }[];
  };
  if (view.state === "MERGED")
    return {
      state: "merged",
      live: view.mergeCommit ? await liveOf(ctx, view.mergeCommit.oid) : false,
    };
  if (view.state === "CLOSED") return { state: "closed" };
  const checks = view.statusCheckRollup ?? [];
  const outcome = (c: (typeof checks)[number]): string =>
    (c.conclusion || c.state || c.status || "").toUpperCase();
  const failed = checks.filter((c) =>
    ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED"].includes(outcome(c)),
  );
  if (failed.length)
    return { state: "failed", failed: failed.map((c) => c.name ?? c.context ?? "a check") };
  const passed = checks.filter((c) =>
    ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(outcome(c)),
  ).length;
  return { state: "checking", passed, running: checks.length - passed };
};
