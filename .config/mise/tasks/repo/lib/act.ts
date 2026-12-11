// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs the workflows locally with act (https://nektosact.com), in Docker, against the recorded
 * events in tests/fixtures/events/. `repo:test --int` runs it everywhere but CI, which runs the
 * workflows themselves.
 *
 * act runs a copy of the work tree with a history of its own: a base commit, then one that
 * changes each fixture's `act.touch` files, so the change filters see what that event changed.
 * `@HEAD@` and `@BASE@` in a fixture become those two commits. The copy drops every
 * `cache-mode:` key, which act's schema doesn't know yet (nektos/act#6249).
 *
 * - Every run: `act -n`, which plans each job without running it, for every workflow against
 *   every fixture of an event it runs on; then ci.yml's `changes` job, for real in a container,
 *   for each fixture with `act.blocks`, checking the stage lists it prints against them.
 * - With `--full`: then every ci.yml stage at regression on every block.
 *
 * Steps that can't run outside GitHub carry `if: ${{ !env.ACT }}`; tests/unit/github/act.test.ts
 * keeps that list. Each run's output goes to .cache/act/, and only a failure prints its path.
 *
 * Usage: `node .config/mise/tasks/repo/lib/act.ts [--full]`
 *
 * @module
 */

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** act's flags, one per line. */
export const ACTRC = ".config/act/actrc";
/** The recorded events, `<event>[.<case>].json`. */
export const EVENTS = "tests/fixtures/events";
/** Where each run's output goes. */
export const LOGS = ".cache/act";
/** The repo's own store for act's cache server, apart from any other act use on the machine. */
export const CACHES = ".cache/act-caches";
/** The workflows act plans. */
export const WORKFLOWS = ".github/workflows";
/** The events no fixture can start: a called workflow runs only from its caller. */
const CALLED = "workflow_call";
/** The fixture whose event deploy.yml and the full ci.yml run start from. */
const DISPATCH = "workflow_dispatch";
/** Keys act's workflow schema rejects. */
const UNKNOWN_KEYS = /^[ \t]*cache-mode:.*\n/gm;
/** The run of blank lines a dropped key can leave, which yamlfmt would fail. */
const BLANKS = /\n{3,}/g;
/** The tag on the copy's base commit. */
const BASE_TAG = "act-base";
/**
 * The copy's own git settings. Its identity covers every command that writes a reflog entry
 * (commit, tag, reset), not only the commits: with none, git guesses one from the hostname.
 */
const GIT_CONFIG = { "user.name": "act", "user.email": "act@localhost", "commit.gpgsign": "false" };
/** A stage list as the changes job prints it. */
const OUTPUT = /::set-output:: (\w+)=(\[.*\])\s*$/gm;
/** What `docker info` needs, said once when it fails. */
export const NO_DOCKER =
  "act needs a running Docker (OrbStack or Docker Desktop): start it and rerun";

/** A command's exit status and output. */
export type Result = { readonly status: number; readonly stdout: string };
/** Runs a command: in `cwd`, with `env`, its output to `log` when given. */
export type Run = (
  cmd: string,
  args: readonly string[],
  opts?: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv; readonly log?: string },
) => Result;

/** Runs a command for real. */
export const shell: Run = (cmd, args, opts = {}) => {
  const fd = opts.log === undefined ? undefined : openSync(opts.log, "w");
  const out = fd ?? "pipe";
  const result = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env,
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    stdio: ["ignore", out, out],
  });
  if (fd !== undefined) closeSync(fd);
  return { status: result.status ?? 1, stdout: result.stdout ?? "" };
};

/** act's flags from an .actrc: a line is one flag, or a flag, a space and its value. */
export const readActrc = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .flatMap((line) => {
      const space = line.indexOf(" ");
      return space < 0 ? [line] : [line.slice(0, space), line.slice(space + 1).trim()];
    });

/** The images the `-P label=image` flags run jobs in. */
export const imagesOf = (flags: readonly string[]): string[] => [
  ...new Set(
    flags.flatMap((flag, i) => {
      const image = flag === "-P" ? flags[i + 1]?.split("=").slice(1).join("=") : undefined;
      return image ? [image] : [];
    }),
  ),
];

/** A recorded event and what act does with it. */
export type Fixture = {
  readonly name: string;
  readonly event: string;
  /** Files the event's change touches. */
  readonly touch: readonly string[];
  /** The stage lists ci.yml's changes job must print for that change. */
  readonly blocks?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly text: string;
};

/** Reads a fixture: its event is the file name up to the first dot. */
export const readFixture = (file: string, text: string): Fixture => {
  const name = basename(file, ".json");
  const act = (JSON.parse(text) as { act?: { touch?: string[]; blocks?: Fixture["blocks"] } }).act;
  return {
    name,
    event: name.split(".")[0] ?? name,
    touch: act?.touch ?? [],
    blocks: act?.blocks,
    text,
  };
};

/** The events a workflow runs on, less workflow_call. */
export const eventsOf = (text: string): string[] => {
  const on = (parse(text) as { on?: unknown } | null)?.on;
  const names =
    typeof on === "string" ? [on] : Array.isArray(on) ? on.map(String) : Object.keys(on ?? {});
  return names.filter((name) => name !== CALLED);
};

/** One act run: its label, the fixture it starts from, and act's arguments before the shared flags. */
export type Job = {
  readonly name: string;
  readonly fixture: Fixture;
  readonly args: readonly string[];
  readonly blocks?: Fixture["blocks"];
};

/** Every act run, in order: the plans, the changes jobs, then with `full` the long runs. */
export const plan = (
  workflows: readonly { readonly file: string; readonly text: string }[],
  fixtures: readonly Fixture[],
  full: boolean,
): Job[] => {
  const ci = `${WORKFLOWS}/ci.yml`;
  const jobs: Job[] = workflows.flatMap((workflow) => {
    const events = eventsOf(workflow.text);
    return fixtures
      .filter((fixture) => events.includes(fixture.event))
      .map((fixture) => ({
        name: `plan ${basename(workflow.file)} on ${fixture.name}`,
        fixture,
        args: [fixture.event, "-n", "-W", workflow.file],
      }));
  });
  for (const fixture of fixtures.filter((f) => f.blocks)) {
    jobs.push({
      name: `run ci.yml changes on ${fixture.name}`,
      fixture,
      args: [CALLED, "-W", ci, "-j", "changes"],
      blocks: fixture.blocks,
    });
  }
  const dispatch = fixtures.find((fixture) => fixture.event === DISPATCH);
  if (full && dispatch) {
    jobs.push({
      name: "run ci.yml, every stage at regression",
      fixture: dispatch,
      args: [CALLED, "-W", ci, "--input", "full=true", "--input", "level=regression"],
    });
  }
  return jobs;
};

/** How the stage lists in a changes job's output differ from the fixture's. */
export const blockProblems = (log: string, blocks: NonNullable<Fixture["blocks"]>): string[] => {
  const printed = new Map([...log.matchAll(OUTPUT)].map((m) => [m[1], m[2]]));
  return Object.entries(blocks).flatMap(([stage, want]) => {
    const got = printed.get(stage);
    return got === JSON.stringify(want)
      ? []
      : [`${stage}: printed ${got ?? "nothing"}, want ${JSON.stringify(want)}`];
  });
};

/** Copies the work tree's files (tracked, and untracked but not ignored) to `dir` as a new repo. */
export const stage = (root: string, dir: string, run: Run): void => {
  const files = run("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root })
    .stdout.split("\0")
    .filter((file) => file && existsSync(join(root, file)));
  for (const file of files) cpSync(join(root, file), join(dir, file), { verbatimSymlinks: true });
  const workflows = join(dir, WORKFLOWS);
  for (const file of existsSync(workflows) ? readdirSync(workflows) : []) {
    const path = join(workflows, file);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(UNKNOWN_KEYS, "").replace(BLANKS, "\n\n"),
    );
  }
  run("git", ["init", "-q", "-b", "main"], { cwd: dir });
  for (const [key, value] of Object.entries(GIT_CONFIG))
    run("git", ["config", key, value], { cwd: dir });
  // act names the repository after origin; without one it guesses.
  const origin = run("git", ["remote", "get-url", "origin"], { cwd: root });
  if (origin.status === 0)
    run("git", ["remote", "add", "origin", origin.stdout.trim()], { cwd: dir });
  run("git", ["add", "-A"], { cwd: dir });
  run("git", ["commit", "-q", "--no-verify", "-m", "base"], { cwd: dir });
  run("git", ["tag", BASE_TAG], { cwd: dir });
};

/** Resets the copy to its base, makes the fixture's change, and writes its event file. */
export const prepare = (dir: string, fixture: Fixture, run: Run): string => {
  run("git", ["reset", "-q", "--hard", BASE_TAG], { cwd: dir });
  for (const file of fixture.touch) appendFileSync(join(dir, file), "\n");
  if (fixture.touch.length > 0) {
    run("git", ["commit", "-q", "--no-verify", "-am", `touch ${fixture.name}`], {
      cwd: dir,
    });
  }
  const sha = (ref: string): string => run("git", ["rev-parse", ref], { cwd: dir }).stdout.trim();
  const event = join(dir, "..", `${fixture.name}.json`);
  writeFileSync(
    event,
    fixture.text.replaceAll("@HEAD@", sha("HEAD")).replaceAll("@BASE@", sha(BASE_TAG)),
  );
  return event;
};

/** Runs every act job for the repo at `root`; returns the exit status. */
export const main = (
  args: readonly string[],
  root = ".",
  run: Run = shell,
  env = process.env,
): number => {
  if (run("docker", ["info"]).status !== 0) {
    console.error(NO_DOCKER);
    return 1;
  }
  const host =
    env["DOCKER_HOST"] ||
    run("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]).stdout.trim();
  const flags = readActrc(readFileSync(join(root, ACTRC), "utf8"));
  for (const image of imagesOf(flags)) {
    if (
      run("docker", ["image", "inspect", image]).status !== 0 &&
      run("docker", ["pull", "-q", image]).status !== 0
    ) {
      console.error(`could not pull ${image}`);
      return 1;
    }
  }
  const read = (dir: string): { file: string; text: string }[] =>
    readdirSync(join(root, dir))
      .filter((file) => /\.(ya?ml|json)$/.test(file))
      .toSorted()
      .map((file) => ({
        file: `${dir}/${file}`,
        text: readFileSync(join(root, dir, file), "utf8"),
      }));
  const fixtures = read(EVENTS).map(({ file, text }) => readFixture(file, text));
  const jobs = plan(read(WORKFLOWS), fixtures, args.includes("--full"));

  const temp = mkdtempSync(join(tmpdir(), "act-"));
  const dir = join(temp, "repo");
  const logs = resolve(root, LOGS);
  mkdirSync(logs, { recursive: true });
  let failed = 0;
  try {
    stage(root, dir, run);
    for (const job of jobs) {
      const started = Date.now();
      const event = prepare(dir, job.fixture, run);
      const log = join(logs, `${job.name.replaceAll(/[^\w.-]+/g, "-")}.log`);
      const result = run(
        "act",
        [...job.args, "-e", event, ...flags, "--cache-server-path", resolve(root, CACHES)],
        {
          cwd: dir,
          env: { ...env, DOCKER_HOST: host },
          log,
        },
      );
      const problems =
        result.status === 0
          ? job.blocks
            ? blockProblems(readFileSync(log, "utf8"), job.blocks)
            : []
          : [`act exited ${result.status}`];
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      console.log(`${problems.length > 0 ? "✗" : "✓"} ${job.name} (${seconds}s)`);
      for (const problem of problems) console.log(`    ${problem}`);
      if (problems.length > 0) {
        console.log(`    log: ${log}`);
        failed += 1;
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  console.log(`act: ${jobs.length - failed} of ${jobs.length} passed`);
  return failed > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; repo:test --int runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
