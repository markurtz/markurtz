// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Keeps the folder READMEs' file tables in step with the files. Each table sits between
 * `<!-- table:<name> -->` and `<!-- /table -->` and has one row per file, keyed by its first cell:
 *
 * - A new file gets a row, a removed file loses its row, and rows stay sorted.
 * - Generated cells (which task reads a config file, what starts a workflow) are rewritten
 *   every time, so they cannot go stale.
 * - Hand-written cells are kept. A new row's is filled from the file's own header comment or
 *   `description:` where it has one, and is `TODO` where it has none.
 *
 * `repo:format` runs it (`--check` writes nothing and fails on any difference), and
 * `repo:lint` runs it with `--todo`, which fails while a table still holds a TODO.
 *
 * Usage: `node .mise/tasks/repo/lib/readmes.ts [--check | --todo]`
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export const TODO = "TODO: describe it";

/** One managed table: where it lives, its header, and how to build each row. */
export interface Table {
  readme: string;
  name: string;
  header: string[];
  /** The files the table lists, as row keys. */
  keys: (files: string[]) => string[];
  /** The cells after the key; `undefined` keeps the hand-written cell at that place. */
  generated: (key: string, all: string[]) => (string | undefined)[];
  /** A new row's hand-written cells. */
  seed: (key: string) => string[];
}

export const files = (): string[] =>
  execFileSync(
    "git",
    ["-c", "core.quotepath=off", "ls-files", "--cached", "--others", "--exclude-standard"],
    {
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter(Boolean);

export const read = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** The first sentence of a file's header comment, after the SPDX lines. */
export const headerSentence = (file: string, comment: string): string => {
  const lines: string[] = [];
  for (const line of read(file).split("\n").slice(2)) {
    // A blank line or a `/**` before a block comment starts nothing yet.
    if (lines.length === 0 && /^\s*(\/\*\*)?\s*$/.test(line)) continue;
    if (!line.startsWith(comment)) break;
    const text = line
      .slice(comment.length)
      .replace(/^\*?\s?/, "")
      .trim();
    if (/^(Managed by|@module|SPDX)/.test(text) || (!text && lines.length === 0)) continue;
    if (!text) break;
    lines.push(text);
  }
  const sentence = /^(.*?[.:])(\s|$)/.exec(lines.join(" "))?.[1] ?? lines.join(" ");
  return sentence.replace(/[.:]$/, "").replace(/\|/g, "\\|") || TODO;
};

/** A project's mise folder, and the project's short name in task names: web for apps/web. */
const PROJECT_MISE = /^(.+)\/\.mise\//;

/** The shared Vitest config every TypeScript project's tests call, and so its test task. */
const PACKAGE_CONFIG = "packages/testing/src/package-config.ts";

/** The task a task file is: `repo:lint` for .mise/tasks/repo/lint, `infra:plan` for infra's. */
const taskOf = (file: string): string | undefined => {
  const root = /^\.mise\/tasks\/([^/]+)\/([^/.]+)(\.[cm]?[jt]s)?$/.exec(file);
  if (root) return `${root[1]}:${root[2]}`;
  const nested = /^(.+)\/\.mise\/tasks\/([^/.]+)(\.[cm]?[jt]s)?$/.exec(file);
  return nested ? `${basename(nested[1] as string)}:${nested[2]}` : undefined;
};

/** The tasks a project's .mise/config.toml defines whose own lines name `needle`. */
const configTasks = (file: string, needle: string): string[] => {
  const project = basename(dirname(dirname(file)));
  return read(file)
    .split(/^(?=\[tasks\.)/m)
    .flatMap((section) => {
      const name = /^\[tasks\.([\w-]+)\]/.exec(section)?.[1];
      return name && section.includes(needle) ? [`${project}:${name}`] : [];
    });
};

/**
 * The tasks a mise file belongs to: a task file is its own task, a project's config gives the
 * tasks it defines, and a helper (anywhere under a lib/ folder) belongs to the tasks that run it. A helper in a
 * project's .mise/lib/ is looked for in that project's .mise/ only; the root's, everywhere. The
 * shared Vitest config belongs to every project's test task, `*:test`.
 */
export const owners = (all: string[], file: string, seen = new Set<string>()): string[] => {
  const task = taskOf(file);
  if (task) return [task];
  if (file === PACKAGE_CONFIG) return ["*:test"];
  const helper = /\/lib\/.+$/.exec(file)?.[0];
  if (!helper || seen.has(file)) return [];
  seen.add(file);
  const scope = PROJECT_MISE.exec(file)?.[0] ?? "";
  return all
    .filter((f) => f !== file && f.startsWith(scope) && isMise(f))
    .flatMap((f) =>
      f.endsWith("/.mise/config.toml")
        ? configTasks(f, helper)
        : read(f).includes(helper)
          ? owners(all, f, seen)
          : [],
    );
};

/** A file mise runs or a task reads: tasks, helpers, project configs and the shared test config. */
const isMise = (f: string): boolean =>
  /^\.mise\/(tasks|lib)\//.test(f) ||
  /^.+\/\.mise\/(tasks\/|lib\/|config\.toml$)/.test(f) ||
  f === PACKAGE_CONFIG;

/** How a task reads in a table: `repo:lint`, or every project's `test`. */
const shown = (task: string): string =>
  task.startsWith("*:") ? `every project's \`${task.slice(2)}\`` : `\`${task}\``;

/**
 * The tasks (and the commit hook) whose files name `file`, or undefined when none does: a tool
 * that finds its own configuration then keeps the hand-written cell.
 */
export const readers = (all: string[], file: string): string | undefined => {
  const tasks = new Set<string>();
  let hook = false;
  for (const path of all.filter((f) => isMise(f) || f === ".pre-commit-config.yaml")) {
    if (path.endsWith("/.mise/config.toml")) {
      for (const task of configTasks(path, file)) tasks.add(task);
      continue;
    }
    if (!read(path).includes(file)) continue;
    if (path === ".pre-commit-config.yaml") hook = true;
    for (const owner of owners(all, path)) tasks.add(owner);
  }
  // Every project's task names the rest of that verb's already.
  const every = new Set([...tasks].filter((t) => t.startsWith("*:")).map((t) => t.slice(1)));
  const found = [...tasks]
    .filter((t) => t.startsWith("*:") || ![...every].some((verb) => t.endsWith(verb)))
    .map(shown)
    .toSorted();
  if (hook) found.push("the commit hook");
  return found.length > 0 ? found.join(", ") : undefined;
};

/** Items in backticks, comma-separated. */
const quoted = (items: string[]): string => items.map((i) => `\`${i}\``).join(", ");

/** A workflow's triggers, from its `on:` key: one event, a list of them, or a map of each to its settings. */
export const triggers = (file: string): string => {
  let on: unknown;
  try {
    on = (parse(read(file)) as Record<string, unknown> | null)?.["on"];
  } catch {
    on = undefined;
  }
  const events: Record<string, unknown> =
    typeof on === "string"
      ? { [on]: null }
      : Array.isArray(on)
        ? Object.fromEntries(on.map((e) => [String(e), null]))
        : on && typeof on === "object"
          ? (on as Record<string, unknown>)
          : {};
  /** A setting of one event as a list: `branches: [main]` and `branches:\n  - main` alike. */
  const list = (event: string, key: string): string[] => {
    const value = (events[event] as Record<string, unknown> | null)?.[key];
    return value === undefined || value === null ? [] : [value].flat().map(String);
  };
  const crons = [(events["schedule"] as { cron?: string }[] | null) ?? []]
    .flat()
    .flatMap((s) => (s?.cron ? [s.cron] : []));
  const words: Record<string, () => string> = {
    push: () => `push to ${quoted(list("push", "branches")) || "any branch"}`,
    pull_request: () =>
      list("pull_request", "types").includes("closed") ? "PR closed" : "pull request",
    merge_group: () => "merge queue",
    schedule: () => `schedule ${quoted(crons)} (UTC)`,
    workflow_call: () => "called by other workflows",
    workflow_dispatch: () => "dispatch",
    workflow_run: () => `after ${quoted(list("workflow_run", "workflows"))}`,
  };
  const text = Object.keys(events)
    .map((e) => (words[e] ?? (() => e))())
    .join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1) || "TODO: no trigger found";
};

const TABLES: Table[] = [
  {
    readme: ".config/README.md",
    name: "config",
    header: ["File", "Tool", "Read by"],
    // A tool that finds its own file (no task names it) keeps the hand-written "Read by".
    keys: (all) =>
      all
        .filter((f) => /^\.config\/[^/]+$/.test(f) && !f.endsWith("README.md"))
        .map((f) => basename(f)),
    generated: (key, all) => [undefined, readers(all, key)],
    seed: () => [TODO, "TODO: no task names it; say which reads it"],
  },
  {
    readme: ".github/WORKFLOWS.md",
    name: "workflows",
    header: ["Workflow", "Trigger", "What it runs"],
    keys: (all) =>
      all.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f)).map((f) => basename(f)),
    generated: (key) => [triggers(`.github/workflows/${key}`), undefined],
    seed: (key) => [headerSentence(`.github/workflows/${key}`, "#")],
  },
  {
    readme: ".github/WORKFLOWS.md",
    name: "actions",
    header: ["Path", "What it does"],
    keys: (all) => [
      ...new Set(
        all
          .filter((f) => /^\.github\/(actions\/[^/]+\/action\.ya?ml|scripts\/[^/]+)$/.test(f))
          .map((f) => (f.includes("/actions/") ? dirname(f) : f).replace(/^\.github\//, "")),
      ),
    ],
    generated: () => [undefined],
    seed: (key) => {
      if (key.startsWith("scripts/")) return [headerSentence(`.github/${key}`, " *")];
      const action = read(`.github/${key}/action.yml`) || read(`.github/${key}/action.yaml`);
      return [/^description:\s*(.+)$/m.exec(action)?.[1]?.trim().replace(/\|/g, "\\|") ?? TODO];
    },
  },
];

/** Splits a table row into cells, keeping escaped pipes. */
export const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

export const strip = (cell: string): string => cell.replace(/`/g, "");

/** The README text with every table of its rebuilt. */
export const render = (readme: string, text: string, all: string[]): string => {
  for (const table of TABLES.filter((t) => t.readme === readme)) {
    const open = `<!-- table:${table.name} -->`;
    const start = text.indexOf(open);
    const end = text.indexOf("<!-- /table -->", start);
    if (start < 0 || end < 0) throw new Error(`${readme}: no ${open} ... <!-- /table --> markers`);
    const old = new Map(
      text
        .slice(start + open.length, end)
        .split("\n")
        .filter((l) => l.startsWith("|"))
        .slice(2)
        .map((l) => cells(l))
        .map((c) => [strip(c[0] ?? ""), c.slice(1)] as const),
    );
    const rows = table
      .keys(all)
      .toSorted()
      .map((key) => {
        // A kept row keeps its hand cells in place; a new row takes them from seed, in order.
        const previous = old.get(key);
        const seed = previous ? [] : table.seed(key);
        let next = 0;
        const rest = table
          .generated(key, all)
          .map((cell, i) => cell ?? (previous ? previous[i] : seed[next++]) ?? TODO);
        return `| \`${key}\` | ${rest.join(" | ")} |`;
      });
    const header = `| ${table.header.join(" | ")} |\n|${" :--- |".repeat(table.header.length)}`;
    text = `${text.slice(0, start)}${open}\n\n${header}\n${rows.join("\n")}\n\n${text.slice(end)}`;
  }
  return text;
};

export const main = (mode: string): number => {
  const all = files();
  let status = 0;
  for (const readme of new Set(TABLES.map((t) => t.readme))) {
    const text = read(readme);
    const next = render(readme, text, all);
    if (mode === "--todo") {
      for (const line of next
        .split("\n")
        .filter((l) => l.startsWith("| `") && l.includes("TODO"))) {
        console.error(`${readme}: fill in the TODO: ${line}`);
        status = 1;
      }
    } else if (next !== text) {
      if (mode === "--check") {
        console.error(`${readme}: its file tables are out of date: run \`mise run format\`.`);
        status = 1;
      } else {
        writeFileSync(readme, next);
        console.log(`Wrote ${readme}`);
      }
    }
  }
  return status;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv[2] ?? "");
