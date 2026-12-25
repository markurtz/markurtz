// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Lists, for each stage job in ci.yml, the blocks it runs for: the changed blocks
 * that have a task for its verb.
 *
 * A block is changed when its paths in .github/filters.yml match (dorny/paths-filter
 * gives the matching filter names). `all` matching, or `--all`, marks every block
 * changed. A block is a project, named by its folder (web, infra), the repo's own checks
 * (repo), or the packages, which run as one job. A toolchain (a block whose tasks are all
 * hidden, such as node) never runs on its own: a change to it marks every block whose tasks
 * call it, directly or through the shared scripts in .mise/lib/.
 *
 * The e2e job runs the projects with end-to-end tests, a tests/e2e/ folder (or e2e/, for the
 * joined tests at the root), whether or not they build anything.
 *
 * A block with nothing to do in a stage at the run's level skips it (SKIPS): infra's build
 * stage only repeats its lint's validation, since CI's build stage holds no keys, and its
 * end-to-end tests check the live domains from the nightly run on.
 *
 * A change to content alone (`--content-only`) also leaves out the jobs that never read it
 * (CONTENT_SKIPS); `--clients` says the client pages' content is part of it.
 *
 * Usage: node .github/scripts/blocks.mjs [--all] [--level=<level>] [--content-only [--clients]] '<JSON list of matching filters>'
 * Writes one `<job>=<JSON list>` line per stage job, for $GITHUB_OUTPUT.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Each stage job, and the verbs a block needs a task for to take part. `e2e` is no verb: a block
 * has it when its project has end-to-end tests.
 */
export const JOBS = {
  quality: ["lint"],
  security: ["scan"],
  test: ["test"],
  build: ["build"],
  e2e: ["test", "e2e"],
};

/** The levels whose end-to-end tests reach live hosts. */
const LIVE_LEVELS = new Set(["nightly", "weekly"]);

/** For each stage job, the blocks that skip it, and at which levels. */
export const SKIPS = {
  build: { infra: () => true },
  e2e: {
    infra: (/** @type {string} */ level) => !LIVE_LEVELS.has(level),
  },
};

/**
 * What a change to content alone leaves out, by block: whether the block skips a stage job. The
 * joined tests drive the client portal, which only the client pages' content reaches; the Site
 * manager's browser tests run on its own fixtures, while its other checks read the real content.
 *
 * @type {Record<string, (at: { job: string, clients: boolean }) => boolean>}
 */
export const CONTENT_SKIPS = {
  tests: ({ clients }) => !clients,
  manage: ({ job }) => job === "e2e",
};

/**
 * The build an e2e block's job downloads, where it isn't its own: the joined tests run against
 * the site's. A run that tests such a block builds that one too, changed or not, so the
 * download always has its artifact.
 */
export const E2E_BUILDS = { tests: "web" };

/** The groups CI runs as one job, though each of their projects has its own tasks. */
export const GROUPS = ["packages"];

/**
 * The block a task belongs to, and its verb: //apps/web:lint is web's lint, //packages/tokens:lint
 * the packages group's, //:repo:lint repo's and //:node:lint the node toolchain's. The root's own
 * verbs, such as //:lint, belong to no block.
 *
 * @param {string} name The task's full name.
 * @returns {{ block: string, verb: string } | undefined}
 */
export const blockOf = (name) => {
  const match = /^\/\/(?:([^/:]+)\/)?([^:]*):(.+)$/.exec(name);
  if (!match) return undefined;
  const [, group, folder, rest] = match;
  if (!folder) {
    const [block, verb] = String(rest).split(":");
    return verb ? { block: String(block), verb } : undefined;
  }
  return { block: group && GROUPS.includes(group) ? group : folder, verb: String(rest) };
};

/**
 * Each block's visible verbs, and what its tasks run: their files, the shared scripts their run
 * lines name, and the run lines themselves, from `mise tasks ls --json --all --hidden`. A block
 * whose project has end-to-end tests gets the `e2e` mark too.
 *
 * @param {{ name: string, hide: boolean, source: string, run?: string[] | null }[]} tasks
 * @param {(path: string) => boolean} exists Whether a folder exists, from the repo's root, where
 *   this runs.
 * @returns {Map<string, { verbs: Set<string>, files: string[] }>}
 */
export const readBlocks = (tasks, exists = existsSync) => {
  const blocks = new Map();
  for (const task of tasks) {
    const owner = blockOf(task.name);
    if (!owner) continue;
    const entry = blocks.get(owner.block) ?? { verbs: new Set(), files: [] };
    if (!task.hide) entry.verbs.add(owner.verb);
    const project = /^(.+)\/\.mise\//.exec(relative(".", task.source))?.[1];
    if (project && [`${project}/tests/e2e`, `${project}/e2e`].some((dir) => exists(dir)))
      entry.verbs.add("e2e");
    if (!task.source.endsWith(".toml")) entry.files.push(task.source);
    for (const line of task.run ?? []) {
      entry.files.push(`run: ${line}`);
      for (const [script] of line.matchAll(/\.mise\/lib\/[\w/.-]+\.sh/g)) entry.files.push(script);
    }
    blocks.set(owner.block, entry);
  }
  return blocks;
};

/** A task file's text, or a run line's own text. */
const readTask = (/** @type {string} */ file) =>
  file.startsWith("run: ") ? file : readFileSync(file, "utf8");

/**
 * One `<job>=<JSON list>` line per stage job: the changed blocks with a task for each of its verbs.
 *
 * @param {Map<string, { verbs: Set<string>, files: string[] }>} blocks
 * @param {string[]} args `--all`, `--level=<level>` and the JSON list of matching filters, as on
 *   the command line. The level is sanity when not given.
 * @param {(file: string) => string} read Reads a task file, to find the toolchains it calls. A
 *   run line (`run: ...`) is read as it is.
 */
export const stageLines = (blocks, args, read = readTask) => {
  const apps = [...blocks].filter(([, b]) => b.verbs.size > 0).map(([name]) => name);
  const toolchains = [...blocks].filter(([, b]) => b.verbs.size === 0).map(([name]) => name);
  const filters = new Set(JSON.parse(args.find((a) => !a.startsWith("--")) ?? "[]"));
  const level = args.find((a) => a.startsWith("--level="))?.slice("--level=".length) || "sanity";
  const contentOnly = args.includes("--content-only");
  const clients = args.includes("--clients");
  const changed = new Set(
    args.includes("--all") || filters.has("all") ? apps : apps.filter((a) => filters.has(a)),
  );
  for (const toolchain of toolchains.filter((t) => filters.has(t)))
    for (const app of apps)
      if (blocks.get(app)?.files.some((file) => read(file).includes(`//:${toolchain}:`)))
        changed.add(app);
  /** @type {Record<string, string[]>} */
  const lists = Object.fromEntries(
    Object.entries(JOBS).map(([job, verbs]) => {
      /** @type {Record<string, (level: string) => boolean>} */
      const skips = SKIPS[/** @type {keyof typeof SKIPS} */ (job)] ?? {};
      const list = [...changed]
        .filter((b) => verbs.every((v) => blocks.get(b)?.verbs.has(v)))
        .filter((b) => !skips[b]?.(level))
        .filter((b) => !(contentOnly && CONTENT_SKIPS[b]?.({ job, clients })));
      return [job, list];
    }),
  );
  for (const block of lists["e2e"] ?? []) {
    /** @type {string | undefined} */
    const needs = E2E_BUILDS[/** @type {keyof typeof E2E_BUILDS} */ (block)];
    if (needs && !lists["build"]?.includes(needs)) lists["build"]?.push(needs);
  }
  return Object.entries(lists).map(([job, list]) => `${job}=${JSON.stringify(list.toSorted())}`);
};

/**
 * Prints each stage's blocks for the command line's filters.
 *
 * @param {string[]} argv The arguments after the script's path.
 */
export const main = (argv) => {
  const tasks = JSON.parse(
    execFileSync("mise", ["tasks", "ls", "--json", "--all", "--hidden"], { encoding: "utf8" }),
  );
  for (const line of stageLines(readBlocks(tasks), argv)) console.log(line);
};

/* v8 ignore if -- runs only as a command; ci.yml runs it that way */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
