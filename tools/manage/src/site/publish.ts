// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Publish: puts what Changes lists live. In order, stopping at the first step that fails:
 *
 * 1. fetches the site's main branch, so Changes compares with what's live now;
 * 2. refuses while a check fails on a changed page (held marks only warn);
 * 3. uploads the staged pictures to the host, so nothing goes live naming a file the host lacks;
 * 4. commits the changed content files, and only those, over main, to a `content/<day>` branch,
 *    and pushes it. The commit is made with a scratch index of its own: the branch checked out,
 *    git's own index and every other file on this machine are never touched;
 * 5. opens a `content:` pull request from it (or adds to the day's one still open) with
 *    auto-merge, which goes live once its checks pass and it merges.
 *
 * Its pull request's checks, its merge and the deploy that puts it live are read back for the
 * panel's foot.
 *
 * @module
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { isDev, refuseInDev } from "../shared/dev.ts";
import { InputError, type Job } from "../shared/job.ts";
import type { Storage } from "../storage.ts";
import { changesOf, type ChangesContext, LIVE, type PageChanges } from "./changes.ts";
import type { Failed } from "./checks.ts";
import { pagesIn, shownAt } from "./document.ts";
import { must, RunError } from "./git.ts";
import { type Uploaded, uploadStaged } from "./stage.ts";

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
}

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
export const planPublish = async (ctx: PublishContext, all: () => readonly string[]) => {
  const changes = await changesOf(ctx);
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
    warnings: found.filter((f) => f.warn),
    clashes: changes.flatMap((p) => p.files.filter((f) => f.clash).map((f) => f.file)),
    code,
    dev: isDev(),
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
 * The pull request's body: the repository's template, its Description filled in with the pages,
 * Content ticked under Type of Change and No AI tools under Use of AI, its other boxes as they are.
 */
export const bodyOf = (root: string, changes: readonly PageChanges[]): string => {
  const file = join(root, ".github", "PULL_REQUEST_TEMPLATE.md");
  const lines = linesOf(changes).join("\n");
  const said = `Published from the Site manager.\n\n${lines}`;
  if (!existsSync(file)) return `## Description\n\n${said}\n`;
  return readFileSync(file, "utf8")
    .replace(/(## Description\s*\n\s*\n)-[ \t]*\n/, `$1${said}\n`)
    .replace(/- \[ \] (Content\b)/, "- [x] $1")
    .replace(/- \[ \] (No AI tools were used)/, "- [x] $1");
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

/**
 * A commit of main with the changed content files as they are here, made with a scratch index.
 *
 * @param parents Its parents: main, and the day's branch when it adds to it.
 * @returns The commit, its tree and each file's blob; no commit when it would change nothing on
 *   main.
 */
const commitOf = async (
  ctx: PublishContext,
  base: string,
  files: readonly { readonly path: string; readonly gone: boolean }[],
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
        // oxlint-disable-next-line no-await-in-loop -- as above
        const blob = (await must(ctx.run, "git", ["hash-object", "-w", "--", f.path])).trim();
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

/**
 * Publishes what Changes lists.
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
  const plan = await planPublish(ctx, all);
  if (plan.changes.length === 0) throw new InputError("nothing differs from what's live");
  if (plan.code.length)
    throw new InputError(
      `this checkout's code differs from what's live (${plan.code.length === 1 ? plan.code[0] : `${plan.code[0]} and ${plan.code.length - 1} more`}): Publish from a checkout of main with only content changed`,
    );
  if (plan.clashes.length)
    throw new InputError(
      `main changed ${plan.clashes.join(", ")} too since this checkout last took it: bring main into this checkout (git pull), then Publish again`,
    );
  // Exactly what Changes showed, at the versions it showed, or nothing.
  const now = plan.changes.flatMap((p) => p.files.map((f) => `${f.file} ${f.stamp ?? ""}`));
  if (
    listed &&
    listed
      .map((f) => `${f.file} ${f.stamp ?? ""}`)
      .toSorted()
      .join("\n") !== now.toSorted().join("\n")
  )
    throw new InputError("Changes moved since you looked: look at them again, then Publish");
  if (plan.failed.length)
    throw new InputError(
      `fix ${plan.failed.length === 1 ? "this check" : `these ${plan.failed.length} checks`} first: ${plan.failed.map((f) => `${f.title}: ${f.message}`).join("; ")}`,
    );
  step("Checking gh");
  await must(ctx.run, "gh", ["auth", "status"]).catch(() => {
    throw new RunError("gh isn't signed in to GitHub here: run gh auth login, then Publish again");
  });
  const uploaded = await uploadStaged(ctx.staged, ctx.host, undefined, job);
  // From here a step that fails leaves what it did: the pictures on the host, a pushed branch. A
  // second Publish picks up from it (the branch is found and given its pull request), so it says so.
  try {
    return await commitAndOpen(ctx, plan, uploaded, job);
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
  uploaded: Uploaded,
  job: Job,
): Promise<Published> => {
  const step = (name: string): void => job.progress?.(0, 0, name);
  const base = (await must(ctx.run, "git", ["rev-parse", `${LIVE}^{commit}`])).trim();
  const files = plan.changes.flatMap((p) =>
    p.files.map((f) => ({ path: posix.join(ctx.prefix, f.file), gone: f.how === "removed" })),
  );
  const title = titleOf(plan.changes);
  step("Committing");
  const { branch, head, pr } = await branchFor(ctx);
  // Adding to the day's open pull request: its commit stays below, main beside it.
  if (head) await must(ctx.run, "git", ["fetch", "--quiet", "origin", `refs/heads/${branch}`]);
  const { commit, tree, blobs } = await commitOf(
    ctx,
    base,
    files,
    `${title}\n\n${linesOf(plan.changes).join("\n")}\n`,
    head ? [head, base] : [base],
  );
  if (!commit) throw new InputError("nothing differs from what's live");
  // Published already, and nothing new since: the pull request carries it.
  if (head && pr && (await must(ctx.run, "git", ["rev-parse", `${head}^{tree}`])).trim() === tree)
    throw new InputError(`this is on its way already, in pull request #${pr.number}`);
  step("Pushing");
  await must(ctx.run, "git", ["push", "--quiet", "origin", `${commit}:refs/heads/${branch}`]);
  let opened = pr;
  if (!opened) {
    const out = await must(
      ctx.run,
      "gh",
      ["pr", "create", "--base", MAIN, "--head", branch, "--title", title, "--body-file", "-"],
      { input: bodyOf(ctx.root, plan.changes) },
    );
    const url = out.trim().split("\n").at(-1) as string;
    const number = /\/pull\/(\d+)$/.exec(url)?.[1];
    if (!number) throw new RunError(`gh pr create named no pull request: ${url}`);
    opened = { url, number: Number(number) };
  }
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
    blobs,
    uploaded,
    files: files.map((f) => f.path),
  };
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
