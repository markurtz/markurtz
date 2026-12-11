// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The act runner: what it plans from the workflows and fixtures, the repo copy it runs them in,
// and how it reports. Docker and act are stood in for; git runs for real in temp folders.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  ACTRC,
  blockProblems,
  eventsOf,
  EVENTS,
  imagesOf,
  LOGS,
  main,
  NO_DOCKER,
  plan,
  prepare,
  readActrc,
  readFixture,
  type Result,
  type Run,
  shell,
  stage,
  WORKFLOWS,
} from "../../../../../.config/mise/tasks/repo/lib/act";
import { captureConsole } from "../../../../helpers/console";
import { tempDir } from "../../../../helpers/fs";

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
    "src/a.ts": "export {};\n",
  });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  return dir;
};

/** A Run that stands in for docker and act and runs git for real; records every call. */
const fake = (answers: Readonly<Record<string, Result>> = {}): Run & { calls: string[] } => {
  const calls: string[] = [];
  const run: Run = (cmd, args, opts = {}) => {
    const line = [cmd, ...args].join(" ");
    calls.push(line);
    if (cmd === "git") return shell(cmd, args, opts);
    const answer = Object.entries(answers).find(([prefix]) => line.startsWith(prefix))?.[1] ?? {
      status: 0,
      stdout: "",
    };
    if (opts.log) execFileSync("sh", ["-c", `printf '%s' "$0" > "$1"`, answer.stdout, opts.log]);
    return answer;
  };
  return Object.assign(run, { calls });
};

describe("shell", { tags: ["sanity"] }, () => {
  test("returns the status and output, or writes the output to a log", () => {
    expect(shell("sh", ["-c", "echo hi; exit 3"])).toEqual({ status: 3, stdout: "hi\n" });
    const log = join(tempDir(), "out.log");
    expect(shell("sh", ["-c", "echo hi"], { log })).toEqual({ status: 0, stdout: "" });
    expect(readFileSync(log, "utf8")).toBe("hi\n");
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
    for (const name of [
      "GIT_AUTHOR_NAME",
      "GIT_AUTHOR_EMAIL",
      "GIT_COMMITTER_NAME",
      "GIT_COMMITTER_EMAIL",
    ])
      vi.stubEnv(name, undefined);
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    const dir = join(tempDir(), "repo");
    stage(repo(), dir, shell);
    prepare(dir, readFixture("pull_request.src.json", event({ touch: ["src/a.ts"] })), shell);
    prepare(dir, readFixture("push.json", event()), shell);
    const emails = execFileSync("git", ["reflog", "--format=%ge"], { cwd: dir, encoding: "utf8" });
    expect(new Set(emails.trim().split("\n"))).toEqual(new Set(["act@localhost"]));
    vi.unstubAllEnvs();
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
  test("fails at once without Docker", () => {
    const printed = captureConsole();
    expect(main([], repo(), fake({ "docker info": { status: 1, stdout: "" } }))).toBe(1);
    expect(printed.error).toEqual([NO_DOCKER]);
  });

  test("pulls a missing image, and fails when it can't", () => {
    captureConsole();
    const missing = { "docker image inspect": { status: 1, stdout: "" } };
    const pulled = fake(missing);
    main([], repo(), pulled, { DOCKER_HOST: "unix:///d.sock" });
    expect(pulled.calls).toContain("docker pull -q img:1");
    expect(pulled.calls.some((call) => call.startsWith("docker context"))).toBe(false);

    const printed = captureConsole();
    expect(
      main([], repo(), fake({ ...missing, "docker pull": { status: 1, stdout: "" } }), {}),
    ).toBe(1);
    expect(printed.error).toEqual(["could not pull img:1"]);
  });

  test("runs every job in a copy with the actrc's flags, and passes when each does", () => {
    const printed = captureConsole();
    const root = repo();
    const run = fake({
      "docker context": { status: 0, stdout: "unix:///ctx.sock\n" },
      "act workflow_call": {
        status: 0,
        stdout: '::set-output:: quality=["repo"]\n::set-output:: test=["repo"]\n',
      },
    });
    expect(main([], root, run, {})).toBe(0);
    const acts = run.calls.filter((call) => call.startsWith("act "));
    expect(acts).toHaveLength(3);
    expect(acts[0]).toMatch(
      / -e \S+pull_request\.src\.json -P ubuntu-latest=img:1 --pull=false --cache-server-path \S+act-caches$/,
    );
    expect(printed.log.at(-1)).toBe("act: 3 of 3 passed");
    expect(existsSync(join(root, LOGS))).toBe(true);
  });

  test("reports a failing run and a wrong stage list with their logs", () => {
    const printed = captureConsole();
    const run = fake({
      "act pull_request": { status: 2, stdout: "" },
      "act workflow_call": { status: 0, stdout: '::set-output:: quality=["web"]\n' },
    });
    expect(main(["--full"], repo(), run, {})).toBe(1);
    expect(printed.log.filter((line) => line.startsWith("✗"))).toHaveLength(2);
    expect(printed.log).toContain("    act exited 2");
    expect(printed.log.filter((line) => line.startsWith("    log: "))).toHaveLength(2);
    expect(printed.log.at(-1)).toBe("act: 2 of 4 passed");
  });
});
