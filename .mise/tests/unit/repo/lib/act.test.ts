// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The act runner: what it plans from the workflows and fixtures, the repo copy it runs them in,
// and how it reports. The job containers go through the egress proxy, and a host it refuses
// fails the run. Docker and act are stood in for; git runs for real in temp folders.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import {
  eventsOf,
  EVENTS,
  main,
  readFixture,
  type Result,
  type Run,
  shell,
  startProxy,
} from "../../../../tasks/repo/lib/act";

const ACTRC = ".config/act/actrc";
const LOGS = ".cache/act";
const WORKFLOWS = ".github/workflows";
/** Where the proxy logs each host it refused, in the logs folder. */
const REFUSED = "egress-refused.log";
/** How long a plan, a run of the changes job and the full run may take. */
const [PLAN_LIMIT_MS, RUN_LIMIT_MS, FULL_LIMIT_MS] = [10 * 60_000, 20 * 60_000, 120 * 60_000];
/** How the command starts the proxy: a test's stand-in for it. */
type StartProxy = NonNullable<Parameters<typeof main>[4]>;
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

/** The status for a command stopped at its limit. */
const TIMED_OUT = 124;

/** Makes a folder a git repo, and gives the folder. */
const inGit = (root: string): string => {
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
};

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

/** The act calls a fake saw. */
const actsOf = (run: { calls: string[] }): string[] =>
  run.calls.filter((call) => call.startsWith("act "));

/** A changes job's output with the stage lists the repo's fixture wants. */
const STAGES = {
  "act workflow_call": {
    status: 0,
    stdout: '::set-output:: quality=["repo"]\n::set-output:: test=["repo"]\n',
  },
};

describe("the actrc's flags", { tags: ["sanity"] }, () => {
  test("one flag per line, a value after the first space, comments and blanks skipped", async () => {
    captureConsole();
    const root = repo();
    writeFileSync(
      join(root, ACTRC),
      "# c\n\n-P a=img:1\n--pull=false\n-P b=img:1\n-P c=reg/x@sha256:0\n-P\n",
    );
    const run = fake(STAGES);
    expect(await main([], root, run, {}, start)).toBe(0);
    expect(actsOf(run)[0]).toContain(
      " -P a=img:1 --pull=false -P b=img:1 -P c=reg/x@sha256:0 -P --cache-server-path ",
    );
    // Each image the flags name is looked for once.
    expect(run.calls.filter((call) => call.startsWith("docker image inspect"))).toEqual([
      "docker image inspect img:1",
      "docker image inspect reg/x@sha256:0",
    ]);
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

/** Runs the repo's jobs with a fake, and gives each job's name and act's arguments before the shared flags. */
const planned = async (root: string, args: string[] = []): Promise<[string, string][]> => {
  const printed = captureConsole();
  const run = fake(STAGES);
  await main(args, root, run, {}, start);
  const names = printed.log
    .filter((line) => line.startsWith("… "))
    .map((line) => line.slice(2, line.indexOf(" (log: ")));
  return actsOf(run).map((call, i) => [names[i] ?? "", call.slice(4, call.indexOf(" -e "))]);
};

describe("the plan", { tags: ["sanity"] }, () => {
  test("plans each workflow on its events' fixtures, then runs the changes job per stage list", async () => {
    expect(await planned(repo())).toEqual([
      ["plan pr.yml on pull_request.src", `pull_request -n -W ${WORKFLOWS}/pr.yml`],
      ["plan pr.yml on workflow_dispatch", `workflow_dispatch -n -W ${WORKFLOWS}/pr.yml`],
      ["run ci.yml changes on pull_request.src", `workflow_call -W ${WORKFLOWS}/ci.yml -j changes`],
    ]);
  });

  test("full adds every ci.yml stage, from the dispatch fixture", async () => {
    const root = repo();
    expect((await planned(root, ["--full"])).slice(3)).toEqual([
      [
        "run ci.yml, every stage at regression",
        `workflow_call -W ${WORKFLOWS}/ci.yml --input full=true --input level=regression`,
      ],
    ]);
    // With no dispatch fixture there is nothing to start the full run from.
    writeFileSync(join(root, EVENTS, "workflow_dispatch.json"), "not a fixture");
    execFileSync("mv", ["workflow_dispatch.json", "workflow_dispatch.txt"], {
      cwd: join(root, EVENTS),
    });
    expect((await planned(root, ["--full"])).map(([name]) => name)).toEqual([
      "plan pr.yml on pull_request.src",
      "run ci.yml changes on pull_request.src",
    ]);
  });

  test("gives plans, the changes runs and the full run their own time limits", async () => {
    captureConsole();
    const limits: (number | undefined)[] = [];
    const base = fake(STAGES);
    const run: Run = (cmd, args, opts = {}) => {
      if (cmd === "act") limits.push(opts.limitMs);
      return base(cmd, args, opts);
    };
    await main(["--full"], repo(), run, {}, start);
    expect(limits).toEqual([PLAN_LIMIT_MS, PLAN_LIMIT_MS, RUN_LIMIT_MS, FULL_LIMIT_MS]);
  });
});

describe("the stage lists a changes job prints", { tags: ["sanity"] }, () => {
  test("each is compared with the fixture's", async () => {
    const printed = captureConsole();
    const wrong = fake({
      "act workflow_call": {
        status: 0,
        stdout:
          '[ci/changes]   ⚙  ::set-output:: quality=["repo"]\n[x] ::set-output:: test=["web"]\n',
      },
    });
    expect(await main([], repo(), wrong, {}, start)).toBe(1);
    expect(printed.log.filter((line) => /^ {4}\w+: printed/.test(line))).toEqual([
      '    test: printed ["web"], want ["repo"]',
    ]);
    printed.log.length = 0;
    expect(await main([], repo(), fake(), {}, start)).toBe(1);
    expect(printed.log.filter((line) => /^ {4}\w+: printed/.test(line))).toEqual([
      '    quality: printed nothing, want ["repo"]',
      '    test: printed nothing, want ["repo"]',
    ]);
  });
});

/** Runs git in a folder and gives what it prints. */
const gitIn = (dir: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

/**
 * A Run that looks at the repo copy each time act starts, before the run ends and the copy is
 * removed: `look` gets the copy's folder and the event file act was given.
 */
const looking = (look: (dir: string, event: string) => void, base: Run = fake(STAGES)): Run => {
  return (cmd, args, opts = {}) => {
    if (cmd === "act") look(opts.cwd ?? "", args[args.indexOf("-e") + 1] ?? "");
    return base(cmd, args, opts);
  };
};

/** A Run that sends git to `base` and answers docker and act itself. */
const gitOnly =
  (base: Run): Run =>
  (cmd, args, opts) =>
    cmd === "git" ? base(cmd, args, opts) : { status: 0, stdout: "127.0.0.1\n" };

describe("the repo copy", { tags: ["sanity"] }, () => {
  test("is the work tree as a new repo without cache-mode, with each fixture's change made", async () => {
    captureConsole();
    const seen: Record<string, unknown>[] = [];
    const run = looking((dir, file) =>
      seen.push({
        workflow: readFileSync(join(dir, WORKFLOWS, "pr.yml"), "utf8"),
        source: existsSync(join(dir, "src/a.ts")),
        changed: gitIn(dir, "diff", "--name-only", "act-base", "HEAD"),
        event: JSON.parse(readFileSync(file, "utf8")) as unknown,
        commits: {
          ref: gitIn(dir, "rev-parse", "HEAD"),
          before: gitIn(dir, "rev-parse", "act-base"),
        },
      }),
    );
    expect(await main([], repo(), run, {}, start)).toBe(0);
    const [touched, plain] = seen as {
      workflow: string;
      source: boolean;
      changed: string;
      event: object;
      commits: { ref: string; before: string };
    }[];
    expect(touched?.workflow).toBe("on: [pull_request, workflow_dispatch]\n\njobs: {}\n");
    expect(touched?.source).toBe(true);
    expect(touched?.changed).toBe("src/a.ts");
    expect(touched?.event).toMatchObject(touched?.commits ?? {});
    // A fixture that touches nothing runs on the base itself.
    expect(plain?.changed).toBe("");
    expect(plain?.commits.ref).toBe(plain?.commits.before);
  });

  test("has its own git identity for every command that writes a reflog", async () => {
    captureConsole();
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
    let emails = "";
    const run = looking((dir) => {
      emails = gitIn(dir, "reflog", "--format=%ge");
    });
    expect(await main([], repo(), run, {}, start)).toBe(0);
    expect(new Set(emails.split("\n"))).toEqual(new Set(["act@localhost"]));
  });

  test("a fixture that touches a missing file, or a git step that fails, stops with its name", async () => {
    captureConsole();
    const gone = repo();
    writeFileSync(
      join(gone, EVENTS, "pull_request.src.json"),
      event({ touch: ["src/gone.ts"], blocks: BLOCKS }),
    );
    await expect(main([], gone, fake(), {}, start)).rejects.toThrow(
      "pull_request.src: touches src/gone.ts, which the repo no longer has",
    );
    // Listing the files is a git step too: with no list there is nothing to stage.
    await expect(main([], repo(), gitOnly(unlisted), {}, start)).rejects.toThrow(
      /^git ls-files -co --exclude-standard -z failed in .* \(exit 128\) fatal: no$/,
    );
    await expect(main([], repo(), gitOnly(refuse), {}, start)).rejects.toThrow(
      /^git tag act-base failed in .*repo \(exit 128\) fatal: nope$/,
    );
  });

  test("a tree with no workflows still stages, and keeps the work tree's origin", async () => {
    captureConsole();
    const root = tempDir({
      "a.txt": "a\n",
      [ACTRC]: "--pull=false\n",
      ".github/egress-hosts.txt": "[github]\ngithub.com  Checkout\n",
      [`${EVENTS}/push.json`]: event({ blocks: {} }),
    });
    mkdirSync(join(root, WORKFLOWS));
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["remote", "add", "origin", "https://example.test/o/r.git"], { cwd: root });
    const seen: string[] = [];
    const run = looking((dir) =>
      seen.push(
        readFileSync(join(dir, "a.txt"), "utf8"),
        gitIn(dir, "remote", "get-url", "origin"),
      ),
    );
    expect(await main([], root, run, {}, start)).toBe(0);
    expect(seen).toEqual(["a\n", "https://example.test/o/r.git"]);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("fails at once without Docker", async () => {
    const printed = captureConsole();
    expect(await main([], repo(), fake({ "docker info": { status: 1, stdout: "" } }))).toBe(1);
    expect(printed.error).toEqual([
      "act needs a running Docker (OrbStack or Docker Desktop): start it and rerun",
    ]);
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
    expect(label).toMatch(/^com\.markurtz\.act-run=[0-9a-f-]{36}$/);
    expect(base.calls).toContain(`docker ps -aq --filter label=${label}`);
  });

  test("a stopped run with no containers left asks for nothing more", async () => {
    captureConsole();
    const base = fake();
    const run: Run = (cmd, args, opts = {}) =>
      cmd === "act" ? { status: 1, stdout: "", timedOut: true } : base(cmd, args, opts);
    expect(await main([], repo(), run, {}, start)).toBe(1);
    expect(base.calls.filter((call) => call.startsWith("docker ps -aq"))).toHaveLength(3);
    expect(base.calls.filter((call) => call.startsWith("docker rm"))).toEqual([]);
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
    expect(printed.log.at(-1)).toBe("act: 2 of 2 passed");
    /** The `--env` values, by name. */
    const env = Object.fromEntries(
      (changesRun ?? []).flatMap((flag, i, flags) =>
        flag === "--env" ? [(flags[i + 1] ?? "").split(/=(.*)/s).slice(0, 2)] : [],
      ),
    );
    // Every proxy variable names the proxy on the host.
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"])
      expect(env[name]).toBe("http://host.docker.internal:8123");
    // Local addresses and the host's own servers stay off the proxy.
    for (const name of ["NO_PROXY", "no_proxy"])
      expect(env[name]).toBe("localhost,127.0.0.1,::1,host.docker.internal,.test");
    // The host is named on Linux too, and act's cache is served where the containers reach it.
    const flags = (changesRun ?? []).join(" ");
    expect(flags).toMatch(
      /--container-options --add-host=host\.docker\.internal:host-gateway --label com\.markurtz\.act-run=\S+/,
    );
    expect(flags).toMatch(
      /--cache-server-addr \S+ --cache-server-port (\d+) --cache-server-external-url http:\/\/host\.docker\.internal:\1/,
    );
  });

  test("fails on a refused host, even when act passed, and names the line to add", async () => {
    const root = hostsRepo();
    const stops: string[] = [];
    const printed = captureConsole();
    const hosts = ["cdn.example.com", "a.example.com", "", "cdn.example.com", "x.noise.net"];
    expect(await main([], root, refusing(root, hosts, []), {}, stoppable(stops))).toBe(1);
    expect(stops).toEqual(["stopped"]);
    // Under each of the two jobs, then once at the end with the line to add: each host once, in
    // order, less the unneeded ones.
    expect(printed.log.filter((line) => line.includes("refused"))).toEqual([
      "    the proxy refused cdn.example.com",
      "    the proxy refused a.example.com",
      "    the proxy refused cdn.example.com",
      "    the proxy refused a.example.com",
      "✗ network: cdn.example.com was refused (not in .github/egress-hosts.txt). " +
        "Add: cdn.example.com                 <why the job needs it>",
      "✗ network: a.example.com was refused (not in .github/egress-hosts.txt). " +
        "Add: a.example.com                   <why the job needs it>",
    ]);
    expect(printed.log.join("\n")).not.toContain("noise.net");
  });
});

/** Asks for a page through the proxy a container run was given, from a process of its own. */
const through = (args: readonly string[], url: string): string => {
  const port = /HTTPS_PROXY=http:\/\/host\.docker\.internal:(\d+)/.exec(args.join(" "))?.[1];
  const script =
    "require('node:http').get({ host: '127.0.0.1', port: process.argv[1], path: process.argv[2] }," +
    " (reply) => { reply.resume(); console.log(reply.statusCode); });";
  return execFileSync(process.execPath, ["-e", script, port ?? "", url], {
    encoding: "utf8",
  }).trim();
};

describe("the real proxy", { tags: ["sanity"] }, () => {
  test("refuses and logs an unlisted host, which fails the run, and stops with it", async () => {
    const printed = captureConsole();
    const root = inGit(hostsRepo());
    const answers: string[] = [];
    const base = fake();
    const run: Run = (cmd, args, opts = {}) => {
      if (cmd === "act" && !args.includes("-n"))
        answers.push(through(args, "http://cdn.example.com/"));
      return base(cmd, args, opts);
    };
    expect(await main([], root, run, {})).toBe(1);
    expect(answers).toEqual(["403"]);
    expect(readFileSync(join(root, LOGS, REFUSED), "utf8")).toBe("cdn.example.com\n");
    expect(printed.log).toContain("    the proxy refused cdn.example.com");
    // A proxy stopped at the run's end is not named as one that died.
    await new Promise((done) => setTimeout(done, 200));
    expect(printed.error).toEqual([]);
  });

  test("a proxy that exits before it listens stops the run", async () => {
    captureConsole();
    // An address this machine doesn't have: the proxy can't listen there.
    await expect(
      main([], inGit(hostsRepo()), fake(), { ACT_BIND_ADDRESS: "203.0.113.1" }),
    ).rejects.toThrow(/^egress proxy exited \d+ before it listened$/);
  });

  test("a proxy that dies under a run is named", async () => {
    // Started by itself: the command's jobs run one after another without a pause in which the
    // proxy's end could be heard, where a real run waits minutes on act.
    const printed = captureConsole();
    const dir = tempDir({ hosts: "[github]\ngithub.com  Checkout\n", log: "" });
    await startProxy(join(dir, "hosts"), join(dir, "log"), "127.0.0.1");
    const pid = execFileSync("pgrep", ["-n", "-f", `egress-proxy.ts ${join(dir, "hosts")}`], {
      encoding: "utf8",
    });
    process.kill(Number(pid.trim()));
    await vi.waitFor(() => expect(printed.error).toHaveLength(1));
    expect(printed.error[0]).toMatch(/^The egress proxy stopped \(exit .*\) while act was running/);
  });
});

/** A Run whose Docker bridge answers this. */
const bridge = (stdout: string, status = 0): Run =>
  fake({ "docker network inspect bridge": { status, stdout } });

/** Runs the rest of a test as on this platform. */
const onPlatform = (platform: NodeJS.Platform): void => {
  const real = process.platform;
  Object.defineProperty(process, "platform", { value: platform });
  onTestFinished(() => void Object.defineProperty(process, "platform", { value: real }));
};

/** A repo whose jobs are plans only, so no cache port is taken on the address. */
const plansOnly = (): string =>
  inGit(
    tempDir({
      [ACTRC]: "--pull=false\n",
      ".github/egress-hosts.txt": "[github]\ngithub.com  Checkout\n",
      [`${WORKFLOWS}/ci.yml`]: "on: workflow_dispatch\njobs: {}\n",
      [`${EVENTS}/workflow_dispatch.json`]: "{}",
    }),
  );

/** The address a run gives the proxy to listen on. */
const addressOf = async (run: Run, env: NodeJS.ProcessEnv = {}): Promise<string[]> => {
  const seen: string[] = [];
  const recording: StartProxy = async (_hosts, _log, address) => {
    seen.push(address);
    return { port: 1, stop: () => {} };
  };
  await main([], plansOnly(), run, env, recording);
  return seen;
};

describe("the address the proxy and the cache listen on", { tags: ["sanity"] }, () => {
  test("the loopback on macOS, the bridge's gateway on Linux, and the one named by hand", async () => {
    captureConsole();
    onPlatform("darwin");
    expect(await addressOf(bridge("172.17.0.1\n"))).toEqual(["127.0.0.1"]);
    onPlatform("linux");
    expect(await addressOf(bridge("172.17.0.1\n"))).toEqual(["172.17.0.1"]);
    expect(await addressOf(bridge("172.17.0.1\n"), { ACT_BIND_ADDRESS: "10.0.0.2" })).toEqual([
      "10.0.0.2",
    ]);
  });

  test("where the bridge can't be read it listens on every interface, and says so", async () => {
    const printed = captureConsole();
    onPlatform("linux");
    expect(await addressOf(bridge("", 1))).toEqual(["0.0.0.0"]);
    expect(await addressOf(bridge("<no value>\n"))).toEqual(["0.0.0.0"]);
    expect(printed.log[0]).toContain("set ACT_BIND_ADDRESS to name one");
  });

  test("a run passes the address to the proxy, the cache port and act's flags", async () => {
    captureConsole();
    onPlatform("linux");
    const seen: string[] = [];
    const recording: StartProxy = async (_hosts, _log, address) => {
      seen.push(address);
      return { port: 1, stop: () => {} };
    };
    const run = fake(STAGES);
    expect(await main(["--full"], repo(), run, {}, recording)).toBe(0);
    const address = "127.0.0.1";
    expect(seen).toEqual([address]);
    expect(actsOf(run).join(" ")).toContain(`--cache-server-addr ${address}`);
  });
});
