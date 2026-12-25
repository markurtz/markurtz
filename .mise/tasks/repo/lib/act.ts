// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Runs the workflows locally with act (https://nektosact.com), in Docker, against the recorded
 * events in .github/tests/fixtures/events/. `repo:test --int` runs it everywhere but CI, which
 * runs the workflows themselves.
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
 * Steps that can't run outside GitHub carry `if: ${{ !env.ACT }}`; .github/tests/unit/act.test.ts
 * keeps that list. Each run's output goes to .cache/act/, and only a failure prints its path.
 *
 * The egress firewall is one of those steps, so the job containers go through a proxy instead
 * (egress-proxy.ts, a child process for the whole run): it lets through every host in
 * .github/egress-hosts.txt but the unneeded group, and refuses the rest. A run that reached a
 * host the list lacks fails, and the end of the output names each such host with the line to
 * add. act's cache server and the proxy listen on one address (bindAddress), never on every
 * interface, and the containers reach both as host.docker.internal, which NO_PROXY keeps off
 * the proxy. Tools that ignore
 * HTTPS_PROXY get past the proxy.
 *
 * Usage: `node .mise/tasks/repo/lib/act.ts [--full]`
 *
 * @module
 */

import { spawn, spawnSync } from "node:child_process";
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
import { createServer, type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { covering, HOSTS_FILE, lineFor, readHosts } from "../../../../.github/scripts/egress.mjs";
import { unneededHosts } from "./egress-proxy.ts";
import { MARK } from "./time-limit.ts";

/** act's flags, one per line. */
export const ACTRC = ".config/act/actrc";
/** The recorded events, `<event>[.<case>].json`. */
export const EVENTS = ".github/tests/fixtures/events";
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

/** The proxy's log of refused hosts, in LOGS. */
export const REFUSED = "egress-refused.log";
/** The proxy, run with node. */
const PROXY = fileURLToPath(new URL("egress-proxy.ts", import.meta.url));
/** How the containers reach the machine act runs on: on Linux too, through the bridge gateway. */
export const HOST_ALIAS = "host.docker.internal";

/** A command's exit status and output; `timedOut` when it was stopped at its time limit. */
export type Result = {
  readonly status: number;
  readonly stdout: string;
  readonly timedOut?: boolean;
};
/** Runs a command: in `cwd`, with `env`, its output to `log`, stopped after `limitMs`. */
export type Run = (
  cmd: string,
  args: readonly string[],
  opts?: {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly log?: string;
    readonly limitMs?: number;
  },
) => Result;

/** The command that runs another with a time limit. */
const TIME_LIMIT = fileURLToPath(new URL("time-limit.ts", import.meta.url));

/** How long a command stopped at its limit has to end (act stops its containers) before SIGKILL. */
export const GRACE_MS = 60_000;

/** Runs a command for real; one with `limitMs` runs through time-limit.ts. */
export const shell: Run = (cmd, args, opts = {}) => {
  const fd = opts.log === undefined ? undefined : openSync(opts.log, "w");
  const out = fd ?? "pipe";
  const [file, argv] =
    opts.limitMs === undefined
      ? [cmd, args]
      : [process.execPath, [TIME_LIMIT, String(opts.limitMs), String(GRACE_MS), cmd, ...args]];
  // Written by time-limit.ts when it stops the command: the status alone can't say, since a
  // command may end with the same number by itself.
  const mark = join(tmpdir(), `time-limit-${randomUUID()}`);
  const result = spawnSync(file, argv, {
    cwd: opts.cwd,
    env: opts.limitMs === undefined ? opts.env : { ...(opts.env ?? process.env), [MARK]: mark },
    encoding: "utf8",
    maxBuffer: 2 ** 28,
    stdio: ["ignore", out, out],
  });
  if (fd !== undefined) closeSync(fd);
  const timedOut = existsSync(mark);
  rmSync(mark, { force: true });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    ...(timedOut ? { timedOut } : {}),
  };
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

/** The proxy act's containers go through: its port, and how to stop it. */
export type Proxy = { readonly port: number; readonly stop: () => void };
/** Starts the proxy on `address` with the host list `hosts`, logging refused hosts to `log`. */
export type StartProxy = (hosts: string, log: string, address: string) => Promise<Proxy>;

/** The variable that names the address by hand, where the one found doesn't suit a machine. */
export const BIND_VAR = "ACT_BIND_ADDRESS";
const LOOPBACK = "127.0.0.1";
const EVERY_INTERFACE = "0.0.0.0";

/**
 * The address the proxy and act's cache server listen on: one the job containers reach as
 * host.docker.internal, and no machine on the network does. On macOS that is the loopback,
 * which Docker Desktop and OrbStack route the name to. On Linux it is the default bridge's
 * gateway, the host's own address on Docker's network. Where that can't be read it listens on
 * every interface, as it always did, and says so.
 */
export const bindAddress = (
  run: Run,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string => {
  if (env[BIND_VAR]) return env[BIND_VAR];
  if (platform === "darwin") return LOOPBACK;
  const gateway = run("docker", [
    "network",
    "inspect",
    "bridge",
    "--format",
    "{{(index .IPAM.Config 0).Gateway}}",
  ]);
  const address = gateway.status === 0 ? gateway.stdout.trim() : "";
  if (/^[\d.]+$/.test(address)) return address;
  console.log(
    `Docker's bridge address can't be read, so the proxy listens on every interface; set ${BIND_VAR} to name one.`,
  );
  return EVERY_INTERFACE;
};

/** Starts egress-proxy.ts as a child process; it exits when its stdin closes, so with act.ts. */
export const startProxy: StartProxy = (hosts, log, address) =>
  new Promise((done, fail) => {
    const child = spawn(process.execPath, [PROXY, hosts, log, address], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    let out = "";
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`egress proxy exited ${code} before it listened`)));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      const port = /^(\d+)\n/.exec(out)?.[1];
      if (port) {
        child.removeAllListeners("exit");
        child.stdout.destroy();
        // A proxy that dies under a run leaves every job failing to connect: name the cause.
        let stopped = false;
        child.once("exit", (code) => {
          if (!stopped)
            console.error(
              `The egress proxy stopped (exit ${code}) while act was running: jobs after this fail to connect.`,
            );
        });
        done({
          port: Number(port),
          stop: () => {
            stopped = true;
            child.kill();
          },
        });
      }
    });
  });

/** A port free on `address` now, for act's cache server. */
export const freePort = (address: string): Promise<number> =>
  new Promise((done, fail) => {
    const server = createServer().once("error", fail);
    server.listen(0, address, () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => done(port));
    });
  });

/**
 * act's flags that send a job container's traffic through the proxy on `port`, and serve act's
 * cache on `cachePort` at `address`, which the containers reach without it. Plans start no
 * container, so they get none.
 */
export const networkFlags = (
  port: number,
  cachePort: number,
  label: string,
  address: string,
): string[] => {
  const proxy = `http://${HOST_ALIAS}:${port}`;
  // .test names are reserved for tests and never resolve; the tests' mock servers answer them.
  const direct = ["localhost", "127.0.0.1", "::1", HOST_ALIAS, ".test"].join(",");
  const env = {
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    https_proxy: proxy,
    http_proxy: proxy,
    NO_PROXY: direct,
    no_proxy: direct,
    // Node's fetch reads the variables above only with this.
    NODE_USE_ENV_PROXY: "1",
  };
  return [
    ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    "--container-options",
    // The label marks this run's containers, so a clean-up takes down only these.
    `--add-host=${HOST_ALIAS}:host-gateway --label ${label}`,
    "--cache-server-addr",
    address,
    "--cache-server-port",
    String(cachePort),
    "--cache-server-external-url",
    `http://${HOST_ALIAS}:${cachePort}`,
  ];
};

/** The hosts in a proxy log, once each in first-seen order, less the `unneeded` patterns. */
export const refusedHosts = (log: string, unneeded: readonly string[]): string[] => [
  ...new Set(
    log
      .split("\n")
      .map((line) => line.trim())
      .filter((host) => host && covering(host, [...unneeded]) === undefined),
  ),
];

/** What to say about a refused host. */
export const refusalLine = (host: string): string =>
  `✗ network: ${host} was refused (not in ${HOSTS_FILE}). Add: ${lineFor(host)}`;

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

/**
 * A workflow's events with each one's settings, from its `on:` key: one event, a list of them,
 * or a map of each to its settings (null where it has none).
 */
export const eventSettings = (text: string): Record<string, unknown> => {
  const on = (parse(text) as { on?: unknown } | null)?.on;
  if (typeof on === "string") return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((event) => [String(event), null]));
  return on && typeof on === "object" ? (on as Record<string, unknown>) : {};
};

/** The events a workflow runs on, less workflow_call. */
export const eventsOf = (text: string): string[] =>
  Object.keys(eventSettings(text)).filter((name) => name !== CALLED);

/** One act run: its label, the fixture it starts from, and act's arguments before the shared flags. */
export type Job = {
  readonly name: string;
  readonly fixture: Fixture;
  readonly args: readonly string[];
  readonly blocks?: Fixture["blocks"];
  /** How long act may take, in ms, before it is stopped. */
  readonly limitMs: number;
};

/** How long a plan may take: it fetches the actions it hasn't seen yet. */
export const PLAN_LIMIT_MS = 10 * 60_000;
/** How long a run of the changes job may take. */
export const RUN_LIMIT_MS = 20 * 60_000;
/** How long the full run of every ci.yml stage may take. */
export const FULL_LIMIT_MS = 120 * 60_000;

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
        limitMs: PLAN_LIMIT_MS,
      }));
  });
  for (const fixture of fixtures.filter((f) => f.blocks)) {
    jobs.push({
      name: `run ci.yml changes on ${fixture.name}`,
      fixture,
      args: [CALLED, "-W", ci, "-j", "changes"],
      blocks: fixture.blocks,
      limitMs: RUN_LIMIT_MS,
    });
  }
  const dispatch = fixtures.find((fixture) => fixture.event === DISPATCH);
  if (full && dispatch) {
    jobs.push({
      name: "run ci.yml, every stage at regression",
      fixture: dispatch,
      args: [CALLED, "-W", ci, "--input", "full=true", "--input", "level=regression"],
      limitMs: FULL_LIMIT_MS,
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

/** Runs git in `dir` and returns its output; a failure stops the run, naming the command. */
const git = (run: Run, dir: string, args: readonly string[]): string => {
  const result = run("git", args, { cwd: dir });
  if (result.status !== 0)
    throw new Error(
      `git ${args.join(" ")} failed in ${dir} (exit ${result.status}) ${result.stdout}`.trim(),
    );
  return result.stdout;
};

/** Copies the work tree's files (tracked, and untracked but not ignored) to `dir` as a new repo. */
export const stage = (root: string, dir: string, run: Run): void => {
  // A failure here stops the run: an empty list would stage an empty repo and plan nothing.
  const files = git(run, root, ["ls-files", "-co", "--exclude-standard", "-z"])
    .split("\0")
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
  git(run, dir, ["init", "-q", "-b", "main"]);
  for (const [key, value] of Object.entries(GIT_CONFIG)) git(run, dir, ["config", key, value]);
  // act names the repository after origin; without one it guesses.
  const origin = run("git", ["remote", "get-url", "origin"], { cwd: root });
  if (origin.status === 0) git(run, dir, ["remote", "add", "origin", origin.stdout.trim()]);
  git(run, dir, ["add", "-A"]);
  git(run, dir, ["commit", "-q", "--no-verify", "--allow-empty", "-m", "base"]);
  git(run, dir, ["tag", BASE_TAG]);
};

/** Resets the copy to its base, makes the fixture's change, and writes its event file. */
export const prepare = (dir: string, fixture: Fixture, run: Run): string => {
  git(run, dir, ["reset", "-q", "--hard", BASE_TAG]);
  // A fixture that names a file the repo no longer has would otherwise test an empty change.
  for (const file of fixture.touch) {
    if (!existsSync(join(dir, file)))
      throw new Error(`${fixture.name}: touches ${file}, which the repo no longer has`);
    appendFileSync(join(dir, file), "\n");
  }
  if (fixture.touch.length > 0)
    git(run, dir, ["commit", "-q", "--no-verify", "-am", `touch ${fixture.name}`]);
  const sha = (ref: string): string => git(run, dir, ["rev-parse", ref]).trim();
  const event = join(dir, "..", `${fixture.name}.json`);
  writeFileSync(
    event,
    fixture.text.replaceAll("@HEAD@", sha("HEAD")).replaceAll("@BASE@", sha(BASE_TAG)),
  );
  return event;
};

/** The label act.ts puts on a run's containers, with a value unique to the run. */
export const RUN_LABEL = "com.markurtz.act-run";

/** Removes the containers carrying `label`, running or stopped: one run's, and no other's. */
export const removeContainers = (run: Run, env: NodeJS.ProcessEnv, label: string): void => {
  const ids = run("docker", ["ps", "-aq", "--filter", `label=${label}`], { env })
    .stdout.split("\n")
    .filter(Boolean);
  if (ids.length > 0) run("docker", ["rm", "-f", ...ids], { env });
};

/** Runs every act job for the repo at `root`; resolves to the exit status. */
export const main = async (
  args: readonly string[],
  root = ".",
  run: Run = shell,
  env = process.env,
  start: StartProxy = startProxy,
): Promise<number> => {
  if (run("docker", ["info"]).status !== 0) {
    console.error(NO_DOCKER);
    return 1;
  }
  const host =
    env["DOCKER_HOST"] ||
    run("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]).stdout.trim();
  const flags = readActrc(readFileSync(join(root, ACTRC), "utf8"));
  for (const image of imagesOf(flags)) {
    if (run("docker", ["image", "inspect", image]).status === 0) continue;
    console.log(`pulling ${image} (once)…`);
    if (run("docker", ["pull", "-q", image]).status !== 0) {
      console.error(`could not pull ${image}`);
      return 1;
    }
  }
  const read = (dir: string, kind: RegExp): { file: string; text: string }[] =>
    readdirSync(join(root, dir))
      .filter((file) => kind.test(file))
      .toSorted()
      .map((file) => ({
        file: `${dir}/${file}`,
        text: readFileSync(join(root, dir, file), "utf8"),
      }));
  // Each folder's own kind: a stray file of the other kind is neither an event nor a workflow.
  const fixtures = read(EVENTS, /\.json$/).map(({ file, text }) => readFixture(file, text));
  const jobs = plan(read(WORKFLOWS, /\.ya?ml$/), fixtures, args.includes("--full"));

  const hostsFile = resolve(root, HOSTS_FILE);
  const unneeded = unneededHosts(readHosts(hostsFile));
  const logs = resolve(root, LOGS);
  mkdirSync(logs, { recursive: true });
  const refusedLog = join(logs, REFUSED);
  writeFileSync(refusedLog, "");
  const address = bindAddress(run, env);
  const proxy = await start(hostsFile, refusedLog, address);
  const label = `${RUN_LABEL}=${randomUUID()}`;
  const temp = mkdtempSync(join(tmpdir(), "act-"));
  const dir = join(temp, "repo");
  // A token GitHub refuses fails every action fetch, where none fetches public actions fine.
  const actEnv: NodeJS.ProcessEnv = {
    ...Object.fromEntries(
      Object.entries(env).filter(([name]) => name !== "GITHUB_TOKEN" && name !== "GH_TOKEN"),
    ),
    // Left out when there is none to name: an empty one is no default to docker's clients.
    ...(host ? { DOCKER_HOST: host } : {}),
  };
  const refused: string[] = [];
  let logged = 0;
  let failed = 0;
  try {
    stage(root, dir, run);
    for (const job of jobs) {
      const started = Date.now();
      const event = prepare(dir, job.fixture, run);
      const log = join(logs, `${job.name.replaceAll(/[^\w.-]+/g, "-")}.log`);
      // Said as it starts, so a long one (a first fetch of an action) shows where it is.
      console.log(`… ${job.name} (log: ${log})`);
      // A cache port of its own for each job that runs: the one before may not have let go.
      const network = job.args.includes("-n")
        ? []
        : // oxlint-disable-next-line no-await-in-loop -- one job at a time, each on a port free now
          networkFlags(proxy.port, await freePort(address), label, address);
      const result = run(
        "act",
        [
          ...job.args,
          "-e",
          event,
          ...flags,
          "--cache-server-path",
          resolve(root, CACHES),
          ...network,
        ],
        {
          cwd: dir,
          env: actEnv,
          log,
          limitMs: job.limitMs,
        },
      );
      // A run stopped at its limit may have been killed before act took its containers down.
      if (result.timedOut) removeContainers(run, actEnv, label);
      const seen = readFileSync(refusedLog, "utf8");
      const blocked = refusedHosts(seen.slice(logged), unneeded);
      logged = seen.length;
      refused.push(...blocked.filter((name) => !refused.includes(name)));
      const problems = [
        ...(result.status === 0
          ? job.blocks
            ? blockProblems(readFileSync(log, "utf8"), job.blocks)
            : []
          : [
              result.timedOut
                ? `act took over ${job.limitMs / 60_000} min, so it was stopped`
                : `act exited ${result.status}`,
            ]),
        ...blocked.map((name) => `the proxy refused ${name}`),
      ];
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      console.log(`${problems.length > 0 ? "✗" : "✓"} ${job.name} (${seconds}s)`);
      for (const problem of problems) console.log(`    ${problem}`);
      if (problems.length > 0) {
        console.log(`    log: ${log}`);
        failed += 1;
      }
    }
  } finally {
    proxy.stop();
    rmSync(temp, { recursive: true, force: true });
  }
  console.log(`act: ${jobs.length - failed} of ${jobs.length} passed`);
  for (const name of refused) console.log(refusalLine(name));
  return failed > 0 ? 1 : 0;
};

/* v8 ignore if -- runs only as a command; repo:test --int runs it that way */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
