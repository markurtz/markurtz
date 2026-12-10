// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Lists, for each stage job in ci.yml, the blocks it runs for: the changed blocks
 * that have a task for its verb.
 *
 * A block is changed when its paths in .github/filters.yml match (dorny/paths-filter
 * gives the matching filter names). `all` matching, or `--all`, marks every block
 * changed. A toolchain (a block whose tasks are all hidden, such as node) never runs
 * on its own: a change to it marks every block whose task files call it.
 *
 * Usage: node .github/scripts/blocks.mjs [--all] '<JSON list of matching filters>'
 * Writes one `<job>=<JSON list>` line per stage job, for $GITHUB_OUTPUT.
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Each stage job, and the verbs a block needs a task for to take part. */
const JOBS = {
  quality: ["lint"],
  security: ["scan"],
  test: ["test"],
  build: ["build"],
  e2e: ["build", "test"],
};

const tasks = JSON.parse(execFileSync("mise", ["tasks", "ls", "--json", "--hidden"], { encoding: "utf8" }));
/** block -> { verbs it shows, task files } */
const blocks = new Map();
for (const task of tasks) {
  const [block, verb] = task.name.split(":");
  if (!verb) continue;
  const entry = blocks.get(block) ?? { verbs: new Set(), files: [] };
  if (!task.hide) entry.verbs.add(verb);
  entry.files.push(task.source);
  blocks.set(block, entry);
}
const apps = [...blocks].filter(([, b]) => b.verbs.size > 0).map(([name]) => name);
const toolchains = [...blocks].filter(([, b]) => b.verbs.size === 0).map(([name]) => name);

const args = process.argv.slice(2);
const filters = new Set(JSON.parse(args.find((a) => a !== "--all") ?? "[]"));
const changed = new Set(args.includes("--all") || filters.has("all") ? apps : apps.filter((a) => filters.has(a)));
for (const toolchain of toolchains.filter((t) => filters.has(t)))
  for (const app of apps)
    if (blocks.get(app).files.some((file) => readFileSync(file, "utf8").includes(`${toolchain}:`))) changed.add(app);

for (const [job, verbs] of Object.entries(JOBS)) {
  const list = [...changed].filter((b) => verbs.every((v) => blocks.get(b).verbs.has(v))).toSorted();
  console.log(`${job}=${JSON.stringify(list)}`);
}
