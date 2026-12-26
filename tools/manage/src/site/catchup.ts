// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Bringing this copy up to date with main once a Publish has merged, from one button in the panel.
 *
 * After a merge, the files Publish sent are already as main holds them here, so `git pull` refuses:
 * they read as local edits it would overwrite. This moves the checkout to main in their place, and
 * only when that is safe:
 *
 * - the checkout is on main, and main here can fast-forward to GitHub's;
 * - every file main changed since is, here, either main's version byte for byte and in its mode
 *   (what Publish sent) or untouched since this copy last took main (git brings in main's);
 * - anything else changes nothing, and says which files differ.
 *
 * It moves in one step: a copy of the index takes main's versions of the published files, git writes
 * only the untouched files main changed, the index is swapped in, and then main moves. The files
 * Publish sent are never written, so the dev site never shows the old content, and every other edit
 * here stays as it is. Stopped at any point, a second press finishes it.
 *
 * @module
 */

import { copyFileSync, lstatSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { must, type Runner } from "./git.ts";
import { MAIN } from "./publish.ts";

/** What it needs: git in the repository's root. */
export interface CatchUpContext {
  readonly run: Runner;
  readonly root: string;
}

/** Why a copy can't be brought up to date, and what to do. */
export type Refusal =
  /** The checkout is on another branch, or on none (`` then). */
  | { readonly why: "branch"; readonly branch: string }
  /** Main here has commits GitHub's main doesn't. */
  | { readonly why: "ahead" }
  /** These files differ here from both main and this copy's last main. */
  | { readonly why: "differs"; readonly files: readonly string[] };

/** Where this copy stands against main, or what bringing it up to date did. */
export type CatchUp =
  | { readonly state: "current" }
  | { readonly state: "behind"; readonly commits: number }
  | { readonly state: "done"; readonly commits: number }
  | ({ readonly state: "refused"; readonly commits: number } & Refusal);

/** GitHub's main, as this checkout last fetched it. */
const THEIRS = `refs/remotes/origin/${MAIN}`;

/** How many paths one git command is given as arguments: a long catch-up is asked in parts. */
const PART = 500;

/** Git's answers for these paths, asked a part at a time; no paths ask nothing. */
const asked = async (
  ctx: CatchUpContext,
  args: readonly string[],
  paths: readonly string[],
): Promise<string[]> => {
  const parts: (readonly string[])[] = [];
  for (let i = 0; i < paths.length; i += PART) parts.push(paths.slice(i, i + PART));
  const outs = await Promise.all(
    parts.map((part) => must(ctx.run, "git", [...args, "--", ...part])),
  );
  return outs.flatMap((out) => out.split("\0").filter(Boolean));
};

/**
 * Each path's mode and blob in a tree, for these paths, as `mode blob`; a path missing from it
 * isn't there.
 */
const blobsIn = async (
  ctx: CatchUpContext,
  tree: string,
  paths: readonly string[],
): Promise<Map<string, string>> => {
  const blobs = new Map<string, string>();
  for (const line of await asked(ctx, ["ls-tree", "-r", "-z", tree], paths)) {
    const [meta = "", path = ""] = line.split("\t");
    const [mode, , blob] = meta.split(" ");
    blobs.set(path, `${mode} ${blob}`);
  }
  return blobs;
};

/** Each path's mode and blob in the index; a path in conflict reads as none at all. */
const indexed = async (
  ctx: CatchUpContext,
  paths: readonly string[],
): Promise<Map<string, string | undefined>> => {
  const blobs = new Map<string, string | undefined>();
  for (const line of await asked(ctx, ["ls-files", "-s", "-z"], paths)) {
    const [meta = "", path = ""] = line.split("\t");
    const [mode, blob, stage] = meta.split(" ");
    blobs.set(path, stage === "0" ? `${mode} ${blob}` : undefined);
  }
  return blobs;
};

/** A file's mode as git stores it: a program's, or a plain file's. */
const modeOf = (mode: number): string => (mode & 0o100 ? "100755" : "100644");

/**
 * Each path's mode and blob as the file here would be stored. A path with no file here isn't
 * there, and neither is one that is a folder or a link here: it matches nothing git holds as a
 * file.
 */
const onDisk = async (
  ctx: CatchUpContext,
  paths: readonly string[],
): Promise<Map<string, string>> => {
  const modes = new Map<string, string>();
  for (const p of paths) {
    const stat = lstatSync(resolve(ctx.root, p), { throwIfNoEntry: false });
    if (stat?.isFile()) modes.set(p, modeOf(stat.mode));
  }
  const here = [...modes.keys()];
  const blobs = new Map<string, string>();
  if (!here.length) return blobs;
  const out = await must(ctx.run, "git", ["hash-object", "--stdin-paths"], {
    input: `${here.join("\n")}\n`,
  });
  out
    .trim()
    .split("\n")
    .forEach((blob, i) => {
      const path = here[i] as string;
      blobs.set(path, `${modes.get(path)} ${blob}`);
    });
  return blobs;
};

/** The paths that differ between two commits, renames as a removal and an addition. */
const pathsBetween = async (ctx: CatchUpContext, a: string, b: string): Promise<string[]> =>
  (await must(ctx.run, "git", ["diff", "--name-only", "--no-renames", "-z", a, b]))
    .split("\0")
    .filter(Boolean);

/**
 * Where this copy stands against main, and, with `write`, brings it up to date when it safely can.
 * It reads GitHub's main as last fetched; `fetch` fetches it first.
 */
export const catchUp = async (
  ctx: CatchUpContext,
  options: { readonly write?: boolean; readonly fetch?: boolean } = {},
): Promise<CatchUp> => {
  if (options.fetch) await must(ctx.run, "git", ["fetch", "--quiet", "origin", MAIN]);
  const head = (await must(ctx.run, "git", ["rev-parse", "HEAD"])).trim();
  const theirs = (await must(ctx.run, "git", ["rev-parse", THEIRS])).trim();
  if (head === theirs) return { state: "current" };
  const commits = Number(
    (await must(ctx.run, "git", ["rev-list", "--count", `HEAD..${THEIRS}`])).trim(),
  );
  const branch = (await ctx.run("git", ["symbolic-ref", "-q", "--short", "HEAD"])).out.trim();
  if (branch !== MAIN) return { state: "refused", commits, why: "branch", branch };
  const ahead = (await ctx.run("git", ["merge-base", "--is-ancestor", "HEAD", THEIRS])).code;
  if (ahead !== 0) return { state: "refused", commits, why: "ahead" };

  const paths = await pathsBetween(ctx, head, theirs);
  const [was, now, index, disk] = await Promise.all([
    blobsIn(ctx, head, paths),
    blobsIn(ctx, theirs, paths),
    indexed(ctx, paths),
    onDisk(ctx, paths),
  ]);
  // Main's version here already (what Publish sent, or a file it removed, gone here too)...
  const published = paths.filter((p) => disk.get(p) === now.get(p));
  // ...or untouched since this copy last took main, in the index too: git brings in main's.
  const untouched = (p: string) => disk.get(p) === was.get(p) && index.get(p) === was.get(p);
  const differs = paths.filter((p) => !published.includes(p) && !untouched(p));
  if (differs.length) return { state: "refused", commits, why: "differs", files: differs };
  if (!options.write) return { state: "behind", commits };

  const real = resolve(
    ctx.root,
    (await must(ctx.run, "git", ["rev-parse", "--git-path", "index"])).trim(),
  );
  const copy = `${real}.manage`;
  const env = { GIT_INDEX_FILE: copy };
  rmSync(copy, { force: true });
  try {
    copyFileSync(real, copy);
    // Main's versions of the published files, from the files here.
    const staged = published.filter((p) => index.get(p) !== now.get(p));
    const present = staged.filter((p) => disk.has(p));
    const gone = staged.filter((p) => !disk.has(p));
    // The paths go on git's input, so a long list is never too long for a command.
    const listed = (list: readonly string[]) => ({ env, input: `${list.join("\0")}\0` });
    // Removals first: a file that became a folder leaves before its folder's files come.
    if (gone.length)
      await must(ctx.run, "git", ["update-index", "--force-remove", "-z", "--stdin"], listed(gone));
    if (present.length)
      await must(ctx.run, "git", ["update-index", "--add", "-z", "--stdin"], listed(present));
    // The untouched files main changed: written here, the published ones left as they are.
    await must(ctx.run, "git", ["read-tree", "-m", "-u", head, theirs], { env });
    renameSync(copy, real);
    await must(ctx.run, "git", [
      "update-ref",
      "-m",
      `manage: up to date with origin/${MAIN}`,
      `refs/heads/${MAIN}`,
      theirs,
      head,
    ]);
    return { state: "done", commits };
  } finally {
    rmSync(copy, { force: true });
  }
};
