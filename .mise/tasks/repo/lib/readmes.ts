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
import { basename, dirname, join, resolve } from "node:path";
import { parse } from "yaml";
import { eventSettings } from "./act.ts";

const TODO = "TODO: describe it";

/** One managed table: where it lives, its header, and how to build each row. */
interface Table {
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

/** A file's text, or nothing when it doesn't exist. */
export const read = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/**
 * Replaces each marked block's body in a file's text, keeping whether it sits on lines of its
 * own. A block is what lies between `<!-- >>> <group>:<name> -->` and `<!-- <<< <group>:<name> -->`.
 *
 * @param text The file's text.
 * @param bodies Each block's new body, by name.
 * @param group The word before the colon in the markers.
 * @param file The file, for the error.
 * @throws When a block's markers are missing.
 */
export const fill = (
  text: string,
  bodies: Readonly<Record<string, string>>,
  group: string,
  file: string,
): string =>
  Object.entries(bodies).reduce((filled, [name, body]) => {
    const re = new RegExp(
      `(<!-- >>> ${group}:${name} -->)(\\n?)[\\s\\S]*?(\\n?)(<!-- <<< ${group}:${name} -->)`,
    );
    if (!re.test(filled)) throw new Error(`${file} has no ${group}:${name} block`);
    return filled.replace(re, (_m, open: string, a: string, b: string, close: string) => {
      const nl = a || b ? "\n" : "";
      return `${open}${nl}${body}${nl}${close}`;
    });
  }, text);

/**
 * Brings a generated file up to date: writes it when its text changed, or with `check` only says
 * that it is stale.
 *
 * @param file The file, as the message names it.
 * @param next The text it should hold.
 * @param check Whether to report instead of write.
 * @param stale What to say when a check finds it out of date.
 * @param root The folder `file` is in.
 * @returns 1 for a failed check, else 0.
 */
export const settle = (
  file: string,
  next: string,
  check: boolean,
  stale: string,
  root = ".",
): number => {
  if (read(join(root, file)) === next) return 0;
  if (check) {
    console.error(stale);
    return 1;
  }
  writeFileSync(join(root, file), next);
  console.log(`Wrote ${file}`);
  return 0;
};

/** Each mise file's text, kept for one run of main: every table row asks for every one again. */
const texts = new Map<string, string>();

/** A mise file's text, read once a run. */
const once = (file: string): string => {
  const path = resolve(file);
  const kept = texts.get(path);
  if (kept !== undefined) return kept;
  const text = read(path);
  texts.set(path, text);
  return text;
};

/** Text as a table cell holds it: a pipe would end the cell. */
export const escaped = (text: string): string => text.replace(/\|/g, "\\|");

/** The first sentence of a file's header comment, after the SPDX lines. */
const headerSentence = (file: string, comment: string): string => {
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
  return escaped(sentence.replace(/[.:]$/, "")) || TODO;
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

/** The root's config, which holds the root's own tasks and the templates projects extend. */
const ROOT_CONFIG = ".mise/config.toml";

/** A config's tables whose own lines name `needle`, by the name `heading` finds in each. */
const sections = (file: string, heading: RegExp, needle: string): string[] =>
  once(file)
    .split(/^(?=\[)/m)
    .flatMap((section) => {
      const name = heading.exec(section)?.[1];
      return name && section.includes(needle) ? [name] : [];
    });

/**
 * The tasks a .mise/config.toml defines whose own lines name `needle`: a project's as
 * `web:lint`, the root's by their name alone. The root's templates count through the tasks that
 * extend them: a helper `ts:lint` runs belongs to every project's lint that extends it.
 */
const configTasks = (all: string[], file: string, needle: string): string[] => {
  if (file !== ROOT_CONFIG) {
    const project = basename(dirname(dirname(file)));
    return sections(file, /^\[tasks\.([\w-]+)\]/, needle).map((name) => `${project}:${name}`);
  }
  const extended = sections(file, /^\[task_templates\."([\w:-]+)"\]/, needle).flatMap((template) =>
    all
      .filter((f) => f.endsWith("/.mise/config.toml"))
      .flatMap((f) => configTasks(all, f, `extends = "${template}"`)),
  );
  return [...sections(file, /^\[tasks\.([\w-]+)\]/, needle), ...extended];
};

/**
 * The tasks a mise file belongs to: a task file is its own task, a project's config gives the
 * tasks it defines, and a helper (anywhere under a lib/ folder) belongs to the tasks that run it. A helper in a
 * project's .mise/lib/ is looked for in that project's .mise/ only; the root's, everywhere. The
 * shared Vitest config belongs to every project's test task, `*:test`.
 */
const owners = (all: string[], file: string, seen = new Set<string>()): string[] => {
  const task = taskOf(file);
  if (task) return [task];
  if (file === PACKAGE_CONFIG) return ["*:test"];
  const helper = /\/lib\/.+$/.exec(file)?.[0];
  if (!helper || seen.has(file)) return [];
  seen.add(file);
  const scope = PROJECT_MISE.exec(file)?.[0] ?? "";
  const found = all
    .filter((f) => f !== file && f.startsWith(scope) && isMise(f))
    .flatMap((f) =>
      isConfig(f)
        ? configTasks(all, f, helper)
        : once(f).includes(helper)
          ? owners(all, f, seen)
          : [],
    );
  return [...new Set(found)];
};

/** A mise config: the root's or a project's. */
const isConfig = (f: string): boolean => f === ROOT_CONFIG || f.endsWith("/.mise/config.toml");

/** A file mise runs or a task reads: tasks, helpers, project configs and the shared test config. */
const isMise = (f: string): boolean =>
  /^\.mise\/(tasks|lib)\//.test(f) ||
  f === ROOT_CONFIG ||
  /^.+\/\.mise\/(tasks\/|lib\/|config\.toml$)/.test(f) ||
  f === PACKAGE_CONFIG;

/** How a task reads in a table: `repo:lint`, or every project's `test`. */
const shown = (task: string): string =>
  task.startsWith("*:") ? `every project's \`${task.slice(2)}\`` : `\`${task}\``;

/**
 * The tasks (and the commit hook) whose files name `file`, or undefined when none does: a tool
 * that finds its own configuration then keeps the hand-written cell.
 */
const readers = (all: string[], file: string): string | undefined => {
  const tasks = new Set<string>();
  let hook = false;
  for (const path of all.filter((f) => isMise(f) || f === ".pre-commit-config.yaml")) {
    if (isConfig(path)) {
      for (const task of configTasks(all, path, file)) tasks.add(task);
      continue;
    }
    if (!once(path).includes(file)) continue;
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
  let events: Record<string, unknown>;
  try {
    events = eventSettings(read(file));
  } catch {
    events = {};
  }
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
      return [escaped(descriptionOf(action)) || TODO];
    },
  },
];

/** An action's description on one line, however its YAML writes it, or nothing. */
const descriptionOf = (action: string): string => {
  try {
    const description = (parse(action) as { description?: unknown } | null)?.description;
    return typeof description === "string" ? description.trim().replace(/\s+/g, " ") : "";
  } catch {
    return "";
  }
};

/** The lines inside a README's managed tables, between each table's markers. */
const tableLines = (text: string): string[] =>
  [...text.matchAll(/<!-- table:[\w-]+ -->\n([\s\S]*?)<!-- \/table -->/g)].flatMap((m) =>
    (m[1] ?? "").split("\n"),
  );

/** The modes the command takes: none writes, --check compares, --todo lists unfilled cells. */
const MODES = new Set(["", "--check", "--todo"]);

/** Splits a table row into cells, keeping escaped pipes. */
export const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

const strip = (cell: string): string => cell.replace(/`/g, "");

/** The README text with every table of its rebuilt. */
const render = (readme: string, text: string, all: string[]): string => {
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
  if (!MODES.has(mode)) {
    console.error(`readmes.ts: unknown argument ${mode}; use --check, --todo or none to write`);
    return 2;
  }
  texts.clear();
  const all = files();
  let status = 0;
  for (const readme of new Set(TABLES.map((t) => t.readme))) {
    const text = read(readme);
    const next = render(readme, text, all);
    if (mode === "--todo") {
      for (const line of tableLines(next).filter(
        (l) => l.startsWith("| `") && l.includes("TODO"),
      )) {
        console.error(`${readme}: fill in the TODO: ${line}`);
        status = 1;
      }
    } else {
      const stale = `${readme}: its file tables are out of date: run \`mise run format\`.`;
      status = Math.max(status, settle(readme, next, mode === "--check", stale));
    }
  }
  return status;
};

/* v8 ignore if -- runs only as a command; the integration tests run it that way */
if (import.meta.main) process.exitCode = main(process.argv[2] ?? "");
