// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The act runner: what it plans from the workflows and fixtures, the repo copy it runs them in,
// and how it reports. The job containers go through the egress proxy, and a host it refuses
// fails the run. Docker and act are stood in for; git runs for real in temp folders.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  ACTRC,
  bindAddress,
  blockProblems,
  eventsOf,
  EVENTS,
  FULL_LIMIT_MS,
  imagesOf,
  LOGS,
  main,
  networkFlags,
  NO_DOCKER,
  plan,
  PLAN_LIMIT_MS,
  prepare,
  readActrc,
  readFixture,
  REFUSED,
  removeContainers,
  RUN_LABEL,
  refusalLine,
  refusedHosts,
  type Result,
  type Run,
  RUN_LIMIT_MS,
  shell,
  stage,
  startProxy,
  type StartProxy,
  WORKFLOWS,
} from "../../../../tasks/repo/lib/act";
/** The status for a command stopped at its limit. */
const TIMED_OUT = 124;
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { tempDir } from "@markurtz/testing/fs";

/** A stage list for every stage. */
const BLOCKS = { quality: ["repo"], test: ["repo"] };

/** A fixture file's text. */
const event = (act?: object): string =>
  JSON.stringify({ ...(act ? { act } : {}), ref: "@HEAD@", before: "@BASE@" });

/** A repo with one workflow (with a cache-mode key), an actrc and three fixtures. */
const repo = (): string => {
  const dir = tempDir({
    [`${WORKFLOWS}/pr.yml`]:
      "on: [pull_request, workflow_dispatch]\n\ncache-mode: read\n\njobs: {}\n",
    [`${WORKFLOWS}/ci.yml`]: "on:\n  workflow_call:\njobs: {}\n",
    [ACTRC]: "# flags\n-P ubuntu-latest=img:1\n--pull=false\n",
    [`${EVENTS}/pull_request.src.json`]: event({ touch: ["src/a.ts"], blocks: BLOCKS }),
    [`${EVENTS}/workflow_dispatch.json`]: event(),
    [`${EVENTS}/README.txt`]: "not a fixture",
    // A file of the other folder's kind is neither: no event to parse, no workflow to plan.
    [`${EVENTS}/notes.yml`]: "on: push\n",
    [`${WORKFLOWS}/data.json`]: "{}\n",
    "src/a.ts": "export {};\n",
    ".github/egress-hosts.txt": "[github]\ngithub.com  Checkout\n",
  });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  return dir;
};

/** git as it runs, but a tag fails: a git step that stops the staging. */
const refuse: Run = (cmd, args, opts) =>
  args[0] === "tag" ? { status: 128, stdout: "fatal: nope" } : shell(cmd, args, opts);

/** Stands in for the egress proxy where a test isn't about it. */
const start: StartProxy = async () => ({ port: 1, stop: () => {} });

/** Docker's bridge, here on the loopback, so a run's cache port can be taken for real. */
const BRIDGE = { "docker network inspect bridge": { status: 0, stdout: "127.0.0.1\n" } };

/** A Run that stands in for docker and act and runs git for real; records every call. */
const fake = (answers: Readonly<Record<string, Result>> = {}): Run & { calls: string[] } => {
  const calls: string[] = [];
  const run: Run = (cmd, args, opts = {}) => {
    const line = [cmd, ...args].join(" ");
    calls.push(line);
    if (cmd === "git") return shell(cmd, args, opts);
    const answer = Object.entries({ ...answers, ...BRIDGE, ...answers }).find(([prefix]) =>
      line.startsWith(prefix),
    )?.[1] ?? { status: 0, stdout: "" };
    if (opts.log) execFileSync("sh", ["-c", `printf '%s' "$0" > "$1"`, answer.stdout, opts.log]);
    return answer;
  };
  return Object.assign(run, { calls });
};

/** A git that cannot list the repo's files. */
const unlisted: Run = (cmd, args, opts) =>
  args[0] === "ls-files" ? { status: 128, stdout: "fatal: no" } : shell(cmd, args, opts);

describe("shell", { tags: ["sanity"] }, () => {
  test("returns the status and output, or writes the output to a log", () => {
    expect(shell("sh", ["-c", "echo hi; exit 3"])).toEqual({ status: 3, stdout: "hi\n" });
    const log = join(tempDir(), "out.log");
    expect(shell("sh", ["-c", "echo hi"], { log })).toEqual({ status: 0, stdout: "" });
    expect(readFileSync(log, "utf8")).toBe("hi\n");
  });

  test("stops a command at its time limit and says so", () => {
    expect(shell("sh", ["-c", "sleep 5"], { limitMs: 100 })).toEqual({
      status: TIMED_OUT,
      stdout: "",
      timedOut: true,
    });
    expect(shell("sh", ["-c", "echo hi; exit 3"], { limitMs: 5000 })).toEqual({
      status: 3,
      stdout: "hi\n",
    });
    // A command that ends with the stop's own status by itself was not stopped.
    expect(shell("sh", ["-c", "exit 124"], { limitMs: 5000 })).toEqual({ status: 124, stdout: "" });
  });

  test("a command that can't start fails", () => {
    expect(shell("no-such-command-here", []).status).toBe(1);
  });
});

describe("readActrc and imagesOf", { tags: ["sanity"] }, () => {
  test("one flag per line, a value after the first space, comments and blanks skipped", () => {
    const flags = readActrc("# c\n\n-P a=img:1\n--pull=false\n-P b=img:1\n-P c=reg/x@sha256:0\n");
    expect(flags).toEqual([
      "-P",
      "a=img:1",
      "--pull=false",
      "-P",
      "b=img:1",
      "-P",
      "c=reg/x@sha256:0",
    ]);
    expect(imagesOf(flags)).toEqual(["img:1", "reg/x@sha256:0"]);
    expect(imagesOf(["-P"])).toEqual([]);
  });
});

describe("readFixture and eventsOf", { tags: ["sanity"] }, () => {
  test("the event is the name up to the first dot; act's keys are optional", () => {
    expect(
      readFixture("x/pull_request.src.json", event({ touch: ["a"], blocks: BLOCKS })),
    ).toMatchObject({
      name: "pull_request.src",
      event: "pull_request",
      touch: ["a"],
      blocks: BLOCKS,
    });
    expect(readFixture("merge_group.json", "{}")).toMatchObject({
      event: "merge_group",
      touch: [],
    });
  });

  test("reads every form of on:, less workflow_call", () => {
    expect(eventsOf("on: push\n")).toEqual(["push"]);
    expect(eventsOf("on: [push, workflow_call]\n")).toEqual(["push"]);
    expect(eventsOf("on:\n  schedule: []\n  workflow_call:\n")).toEqual(["schedule"]);
    expect(eventsOf("")).toEqual([]);
  });
});

describe("plan", { tags: ["sanity"] }, () => {
  const fixtures = [
    readFixture("pull_request.src.json", event({ blocks: BLOCKS })),
    readFixture("push.json", event()),
    readFixture("workflow_dispatch.json", event()),
  ];
  const workflows = [
    { file: `${WORKFLOWS}/pr.yml`, text: "on: [pull_request, workflow_dispatch]\n" },
  ];

  test("plans each workflow on its events' fixtures, then runs the changes job per stage list", () => {
    expect(plan(workflows, fixtures, false).map((job) => [job.name, job.args.join(" ")])).toEqual([
      ["plan pr.yml on pull_request.src", `pull_request -n -W ${WORKFLOWS}/pr.yml`],
      ["plan pr.yml on workflow_dispatch", `workflow_dispatch -n -W ${WORKFLOWS}/pr.yml`],
      ["run ci.yml changes on pull_request.src", `workflow_call -W ${WORKFLOWS}/ci.yml -j changes`],
    ]);
  });

  test("full adds every ci.yml stage, from the dispatch fixture", () => {
    expect(
      plan(workflows, fixtures, true)
        .slice(3)
        .map((job) => job.name),
    ).toEqual(["run ci.yml, every stage at regression"]);
    expect(plan([], fixtures.slice(0, 2), true)).toHaveLength(1);
  });

  test("gives plans, the changes runs and the full run their own time limits", () => {
    expect(plan(workflows, fixtures, true).map((job) => job.limitMs)).toEqual([
      PLAN_LIMIT_MS,
      PLAN_LIMIT_MS,
      RUN_LIMIT_MS,
      FULL_LIMIT_MS,
    ]);
  });
});

describe("blockProblems", { tags: ["sanity"] }, () => {
  test("compares each printed stage list with the fixture's", () => {
    const log =
      '[ci/changes]   ⚙  ::set-output:: quality=["repo"]\n[x] ::set-output:: test=["web"]\n';
    expect(blockProblems(log, BLOCKS)).toEqual(['test: printed ["web"], want ["repo"]']);
    expect(blockProblems("", { build: [] })).toEqual(["build: printed nothing, want []"]);
  });
});

describe("stage and prepare", { tags: ["sanity"] }, () => {
  test("copies the work tree to a new repo without cache-mode, then makes each fixture's change", () => {
    const root = repo();
    const dir = join(tempDir(), "repo");
    stage(root, dir, shell);
    expect(readFileSync(join(dir, WORKFLOWS, "pr.yml"), "utf8")).toBe(
      "on: [pull_request, workflow_dispatch]\n\njobs: {}\n",
    );
    expect(existsSync(join(dir, "src/a.ts"))).toBe(true);

    const git = (...args: string[]): string =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
    const touched = readFixture("pull_request.src.json", event({ touch: ["src/a.ts"] }));
    const file = prepare(dir, touched, shell);
    expect(git("diff", "--name-only", "act-base", "HEAD")).toBe("src/a.ts");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      ref: git("rev-parse", "HEAD"),
      before: git("rev-parse", "act-base"),
    });

    prepare(dir, readFixture("push.json", event()), shell);
    expect(git("rev-parse", "HEAD")).toBe(git("rev-parse", "act-base"));
  });

  test("the copy has its own git identity for every command that writes a reflog", () => {
    // As on the CI runner: no identity in the environment or any config, so git would guess one
    // from the hostname, a lookup that stalls behind the egress firewall.
    withEnv({
      GIT_AUTHOR_NAME: undefined,
      GIT_AUTHOR_EMAIL: undefined,
      GIT_COMMITTER_NAME: undefined,
      GIT_COMMITTER_EMAIL: undefined,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    });
    const dir = join(tempDir(), "repo");
    stage(repo(), dir, shell);
    prepare(dir, readFixture("pull_request.src.json", event({ touch: ["src/a.ts"] })), shell);
    prepare(dir, readFixture("push.json", event()), shell);
    const emails = execFileSync("git", ["reflog", "--format=%ge"], { cwd: dir, encoding: "utf8" });
    expect(new Set(emails.trim().split("\n"))).toEqual(new Set(["act@localhost"]));
  });

  test("a fixture that touches a missing file, or a git step that fails, stops with its name", () => {
    const dir = join(tempDir(), "repo");
    stage(repo(), dir, shell);
    expect(() =>
      prepare(dir, readFixture("pull_request.src.json", event({ touch: ["src/gone.ts"] })), shell),
    ).toThrow("pull_request.src: touches src/gone.ts, which the repo no longer has");
    // Listing the files is a git step too: with no list there is nothing to stage.
    expect(() => stage(repo(), join(tempDir(), "repo"), unlisted)).toThrow(
      /^git ls-files -co --exclude-standard -z failed in .* \(exit 128\) fatal: no$/,
    );
    const other = join(tempDir(), "repo");
    expect(() => stage(repo(), other, refuse)).toThrow(
      `git tag act-base failed in ${other} (exit 128) fatal: nope`,
    );
  });

  test("a tree with no workflows still stages, and keeps the work tree's origin", () => {
    const root = tempDir({ "a.txt": "a\n" });
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["remote", "add", "origin", "https://example.test/o/r.git"], { cwd: root });
    const dir = join(tempDir(), "repo");
    stage(root, dir, shell);
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("a\n");
    const origin = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(origin.trim()).toBe("https://example.test/o/r.git");
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("fails at once without Docker", async () => {
    const printed = captureConsole();
    expect(await main([], repo(), fake({ "docker info": { status: 1, stdout: "" } }))).toBe(1);
    expect(printed.error).toEqual([NO_DOCKER]);
  });

  test("pulls a missing image, and fails when it can't", async () => {
    const printed0 = captureConsole();
    const missing = { "docker image inspect": { status: 1, stdout: "" } };
    const pulled = fake(missing);
    await main([], repo(), pulled, { DOCKER_HOST: "unix:///d.sock" }, start);
    expect(pulled.calls).toContain("docker pull -q img:1");
    expect(printed0.log).toContain("pulling img:1 (once)…");
    expect(pulled.calls.some((call) => call.startsWith("docker context"))).toBe(false);

    const printed = captureConsole();
    expect(
      await main([], repo(), fake({ ...missing, "docker pull": { status: 1, stdout: "" } }), {}),
    ).toBe(1);
    expect(printed.error).toEqual(["could not pull img:1"]);
  });

  test("runs every job in a copy with the actrc's flags, and passes when each does", async () => {
    const printed = captureConsole();
    const root = repo();
    const run = fake({
      "docker context": { status: 0, stdout: "unix:///ctx.sock\n" },
      "act workflow_call": {
        status: 0,
        stdout: '::set-output:: quality=["repo"]\n::set-output:: test=["repo"]\n',
      },
    });
    expect(await main([], root, run, {}, start)).toBe(0);
    const acts = run.calls.filter((call) => call.startsWith("act "));
    expect(acts).toHaveLength(3);
    expect(acts[0]).toMatch(
      / -e \S+pull_request\.src\.json -P ubuntu-latest=img:1 --pull=false --cache-server-path \S+act-caches$/,
    );
    expect(printed.log.at(-1)).toBe("act: 3 of 3 passed");
    expect(existsSync(join(root, LOGS))).toBe(true);
  });

  test("reports a failing run and a wrong stage list with their logs", async () => {
    const printed = captureConsole();
    const run = fake({
      "act pull_request": { status: 2, stdout: "" },
      "act workflow_call": { status: 0, stdout: '::set-output:: quality=["web"]\n' },
    });
    expect(await main(["--full"], repo(), run, {}, start)).toBe(1);
    expect(printed.log.filter((line) => line.startsWith("✗"))).toHaveLength(2);
    expect(printed.log).toContain("    act exited 2");
    expect(printed.log.filter((line) => line.startsWith("    log: "))).toHaveLength(2);
    expect(printed.log.at(-1)).toBe("act: 2 of 4 passed");
  });

  test("says each run as it starts, and names one stopped at its time limit", async () => {
    const printed = captureConsole();
    const limits: (number | undefined)[] = [];
    const envs: NodeJS.ProcessEnv[] = [];
    const base = fake({
      "docker ps -aq": { status: 0, stdout: "c1\nc2\n" },
      "act workflow_call": {
        status: 0,
        stdout: '::set-output:: quality=["repo"]\n::set-output:: test=["repo"]\n',
      },
    });
    const run: Run = (cmd, args, opts = {}) => {
      const result = base(cmd, args, opts);
      if (cmd !== "act") return result;
      limits.push(opts.limitMs);
      envs.push(opts.env ?? {});
      return args.includes("-n") ? { status: 1, stdout: "", timedOut: true } : result;
    };
    expect(
      await main([], repo(), run, { GITHUB_TOKEN: "x", GH_TOKEN: "y", KEEP: "1" }, start),
    ).toBe(1);
    // act fetches public actions with no token: one GitHub refuses would fail every fetch.
    expect(envs.map((e) => [e["GITHUB_TOKEN"], e["GH_TOKEN"], e["KEEP"]])).toEqual(
      Array.from({ length: 3 }, () => [undefined, undefined, "1"]),
    );
    // With no Docker host named anywhere, none is passed: an empty one is no default.
    expect(envs.filter((e) => "DOCKER_HOST" in e)).toEqual([]);
    expect(limits).toEqual([PLAN_LIMIT_MS, PLAN_LIMIT_MS, RUN_LIMIT_MS]);
    expect(printed.log.filter((line) => line.startsWith("… "))).toHaveLength(3);
    expect(printed.log[0]).toMatch(/^… plan pr\.yml on pull_request\.src \(log: \S+\.log\)$/);
    expect(printed.log).toContain(
      `    act took over ${PLAN_LIMIT_MS / 60_000} min, so it was stopped`,
    );
    // Each stopped run takes down the containers act left: two plans, two removals.
    expect(base.calls.filter((call) => call === "docker rm -f c1 c2")).toHaveLength(2);
    // The clean-up asks for this run's label alone, the one the container runs carry.
    const label = /--label (\S+)/.exec(
      base.calls.find((c) => c.startsWith("act workflow_call")) ?? "",
    )?.[1];
    expect(label).toMatch(new RegExp(`^${RUN_LABEL}=[0-9a-f-]{36}$`));
    expect(base.calls).toContain(`docker ps -aq --filter label=${label}`);
  });
});

describe("removeContainers", { tags: ["sanity"] }, () => {
  test("removes the run's containers, by its label, and asks nothing more when there are none", () => {
    const some = fake({ "docker ps": { status: 0, stdout: "a\nb\n" } });
    removeContainers(some, {}, "run=1");
    expect(some.calls).toEqual(["docker ps -aq --filter label=run=1", "docker rm -f a b"]);
    const none = fake();
    removeContainers(none, {}, "run=1");
    expect(none.calls).toEqual(["docker ps -aq --filter label=run=1"]);
  });
});

describe("networkFlags", { tags: ["sanity"] }, () => {
  const flags = networkFlags(8123, 9456, "run=1", "172.17.0.1");
  /** The `--env` values, by name. */
  const env = Object.fromEntries(
    flags.flatMap((flag, i) =>
      flag === "--env" ? [(flags[i + 1] ?? "").split(/=(.*)/s).slice(0, 2)] : [],
    ),
  );

  test("sends every proxy variable to the proxy on the host", () => {
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"])
      expect(env[name]).toBe("http://host.docker.internal:8123");
  });

  test("keeps local addresses and the host's own servers off the proxy", () => {
    for (const name of ["NO_PROXY", "no_proxy"])
      expect(env[name]).toBe("localhost,127.0.0.1,::1,host.docker.internal,.test");
  });

  test("names the host on Linux too, and serves act's cache where the containers reach it", () => {
    expect(flags.join(" ")).toContain(
      "--container-options --add-host=host.docker.internal:host-gateway --label run=1",
    );
    expect(flags.join(" ")).toContain(
      "--cache-server-addr 172.17.0.1 --cache-server-port 9456 " +
        "--cache-server-external-url http://host.docker.internal:9456",
    );
  });
});

describe("refusedHosts", { tags: ["sanity"] }, () => {
  test("lists each host once, in order, less the unneeded ones", () => {
    const log = "b.example.com\na.example.com\n\nb.example.com\nx.noise.net\n";
    expect(refusedHosts(log, ["*.noise.net"])).toEqual(["b.example.com", "a.example.com"]);
  });

  test("says which line to add", () => {
    expect(refusalLine("cdn.example.com")).toBe(
      "✗ network: cdn.example.com was refused (not in .github/egress-hosts.txt). " +
        "Add: cdn.example.com                 <why the job needs it>",
    );
  });
});

/** A repo with one workflow, a plan fixture and a changes-job fixture. */
const hostsRepo = (): string =>
  tempDir({
    ".config/act/actrc": "--pull=false\n",
    ".github/egress-hosts.txt": "[github]\ngithub.com  Checkout\n[unneeded]\n*.noise.net  Noise\n",
    ".github/workflows/ci.yml": "on: workflow_dispatch\njobs: {}\n",
    [`${EVENTS}/workflow_dispatch.json`]: JSON.stringify({ act: { blocks: {} } }),
  });

/** A fake shell whose act runs make the proxy refuse `hosts`; it keeps each act call's args. */
const refusing = (root: string, hosts: readonly string[], acts: string[][]): Run => {
  return (cmd, args, opts) => {
    if (cmd === "act") {
      acts.push([...args]);
      if (opts?.log) writeFileSync(opts.log, "");
      for (const host of hosts) appendFileSync(join(root, LOGS, REFUSED), `${host}\n`);
    }
    return { status: 0, stdout: "" };
  };
};

/** A proxy that never listens, and records that it was stopped. */
const stoppable =
  (stops: string[]): StartProxy =>
  (hosts) => {
    expect(readFileSync(hosts, "utf8")).toContain("[github]");
    return Promise.resolve({ port: 8123, stop: () => void stops.push("stopped") });
  };

describe("main and the proxy", { tags: ["sanity"] }, () => {
  test("passes when the proxy refused nothing, and gives only the container runs the proxy", async () => {
    const root = hostsRepo();
    const acts: string[][] = [];
    const stops: string[] = [];
    const printed = captureConsole();
    expect(await main([], root, refusing(root, [], acts), {}, stoppable(stops))).toBe(0);
    expect(stops).toEqual(["stopped"]);
    const [planRun, changesRun] = acts;
    expect(planRun).toContain("-n");
    expect(planRun).not.toContain("--container-options");
    expect(changesRun).toContain("HTTPS_PROXY=http://host.docker.internal:8123");
    expect(printed.log.at(-1)).toBe("act: 2 of 2 passed");
  });

  test("fails on a refused host, even when act passed, and names the line to add", async () => {
    const root = hostsRepo();
    const stops: string[] = [];
    const printed = captureConsole();
    const run = refusing(root, ["cdn.example.com", "x.noise.net"], []);
    expect(await main([], root, run, {}, stoppable(stops))).toBe(1);
    expect(stops).toEqual(["stopped"]);
    expect(printed.log).toContain("    the proxy refused cdn.example.com");
    expect(printed.log).toContain(refusalLine("cdn.example.com"));
    expect(printed.log.join("\n")).not.toContain("noise.net");
  });
});

describe("startProxy", { tags: ["sanity"] }, () => {
  test("starts the real proxy, which refuses and logs an unlisted host until it is stopped", async () => {
    const dir = tempDir({ hosts: "[github]\ngithub.com  Checkout\n", log: "" });
    const { port, stop } = await startProxy(join(dir, "hosts"), join(dir, "log"), "127.0.0.1");
    onTestFinished(stop);
    const status = await new Promise((done, fail) => {
      get({ host: "127.0.0.1", port, path: "http://cdn.example.com/" }, (reply) => {
        reply.resume();
        done(reply.statusCode);
      }).on("error", fail);
    });
    expect(status).toBe(403);
    expect(readFileSync(join(dir, "log"), "utf8")).toBe("cdn.example.com\n");
  });

  test("fails when the proxy exits before it listens", async () => {
    // No log path, so the proxy prints its usage and exits.
    await expect(startProxy("hosts", "", "127.0.0.1")).rejects.toThrow("egress proxy exited 2");
  });

  test("a proxy that dies under a run is named; one stopped at the run's end is not", async () => {
    const printed = captureConsole();
    const dir = tempDir({ hosts: "[github]\ngithub.com  Checkout\n", log: "" });
    await startProxy(join(dir, "hosts"), join(dir, "log"), "127.0.0.1");
    const pid = Number(
      execFileSync("pgrep", ["-n", "-f", `egress-proxy.ts ${join(dir, "hosts")}`], {
        encoding: "utf8",
      }).trim(),
    );
    process.kill(pid);
    await vi.waitFor(() => expect(printed.error).toHaveLength(1));
    expect(printed.error[0]).toMatch(/^The egress proxy stopped \(exit .*\) while act was running/);
    const stopped = await startProxy(join(dir, "hosts"), join(dir, "log"), "127.0.0.1");
    stopped.stop();
    await new Promise((done) => setTimeout(done, 200));
    expect(printed.error).toHaveLength(1);
  });
});

/** A Run whose Docker bridge answers this. */
const bridge = (stdout: string, status = 0): Run =>
  fake({ "docker network inspect bridge": { status, stdout } });

describe("bindAddress", { tags: ["sanity"] }, () => {
  test("the loopback on macOS, the bridge's gateway on Linux, and the one named by hand", () => {
    expect(bindAddress(bridge("172.17.0.1\n"), {}, "darwin")).toBe("127.0.0.1");
    expect(bindAddress(bridge("172.17.0.1\n"), {}, "linux")).toBe("172.17.0.1");
    expect(bindAddress(bridge("172.17.0.1\n"), { ACT_BIND_ADDRESS: "10.0.0.2" }, "linux")).toBe(
      "10.0.0.2",
    );
  });

  test("where the bridge can't be read it listens on every interface, and says so", () => {
    const printed = captureConsole();
    expect(bindAddress(bridge("", 1), {}, "linux")).toBe("0.0.0.0");
    expect(bindAddress(bridge("<no value>\n"), {}, "linux")).toBe("0.0.0.0");
    expect(printed.log[0]).toContain("set ACT_BIND_ADDRESS to name one");
  });

  test("a run passes the address to the proxy, the cache port and act's flags", async () => {
    captureConsole();
    const seen: string[] = [];
    const recording: StartProxy = async (_hosts, _log, address) => {
      seen.push(address);
      return { port: 1, stop: () => {} };
    };
    const run = fake({
      "act workflow_call": {
        status: 0,
        stdout: '::set-output:: quality=["repo"]\n::set-output:: test=["repo"]\n',
      },
    });
    expect(await main(["--full"], repo(), run, {}, recording)).toBe(0);
    const address = "127.0.0.1";
    expect(seen).toEqual([address]);
    expect(run.calls.filter((call) => call.startsWith("act ")).join(" ")).toContain(
      `--cache-server-addr ${address}`,
    );
  });
});
