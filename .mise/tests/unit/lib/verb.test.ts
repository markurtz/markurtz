// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The root verb runner under macOS's Bash 3.2: it runs each project's task, or the named ones',
// with the verb's flags, and fails when it has no task to run or cannot list them.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO, readIn, tempDir } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const TASK = ".mise/lib/verb.sh";
const BASH = existsSync("/bin/bash") ? "/bin/bash" : "bash";

/** Runs `serve --block "api web"` with a mise whose two servers do what `servers` says. */
const served = (servers: string[]) => {
  const mise = [
    "#!/bin/bash",
    'if [ "$1" = tasks ]; then printf "//apps/api:serve  The Worker\\n//apps/web:serve  The site\\n"; exit 0; fi',
    ...servers,
  ].join("\n");
  const dir = tempDir({ "bin/mise": mise });
  chmodSync(join(dir, "bin/mise"), 0o755);
  mkdirSync(join(dir, ".mise/lib"), { recursive: true });
  for (const file of [TASK, ".mise/lib/task.sh"]) copyFileSync(join(REPO, file), join(dir, file));
  const run = spawnSync(BASH, [TASK, "serve"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 20_000,
    env: {
      PATH: `${join(dir, "bin")}:${process.env["PATH"]}`,
      HOME: dir,
      usage_block: "api web",
    },
  });
  const pid = readIn(dir, "server.pid").trim();
  const state = spawnSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8" }).stdout.trim();
  spawnSync("kill", ["-KILL", pid]);
  return {
    code: run.status,
    signal: run.signal,
    server: /^(?:Z.*)?$/u.test(state) ? "gone" : state,
  };
};

describe("verb.sh", { tags: ["sanity"] }, () => {
  test("with no task to run, fails rather than passing having run nothing", () => {
    const run = runTask(
      TASK,
      { mise: { out: "" } },
      { env: { usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(run.stderr).toBe("error: no project has a task task, so task ran nothing\n");
    expect(run.code).toBe(1);
    expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
  });

  test("fails when mise cannot list the tasks, whatever it printed", () => {
    for (const out of ["", "//:repo:task  The repo's"]) {
      const run = runTask(
        TASK,
        { mise: { out, codeFor: { tasks: 1 } } },
        { args: ["task"], shell: BASH },
      );
      expect(run.stderr).toBe("error: mise could not list the tasks, so task ran nothing\n");
      expect(run.code).toBe(1);
      expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
    }
  });

  test("a flag that takes a value keeps it, even the words true and false", () => {
    for (const target of ["true", "false", "dev"]) {
      const run = runTask(
        TASK,
        { mise: { out: "//:repo:task  The repo's" } },
        { env: { usage_target: target, usage_all: "false" }, args: ["task"], shell: BASH },
      );
      expect(readIn(run.dir, "mise.log").split("\n")[1]).toBe(
        `run --quiet //:repo:task --target ${target}`,
      );
    }
  });

  test("a value that holds a line starting usage_ is never read as a flag", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//:repo:task  The repo's" } },
      { env: { NOTES: "first\nusage_all=true", usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(readIn(run.dir, "mise.log").split("\n")[1]).toBe("run --quiet //:repo:task --check");
  });

  /** mise's task list: the root's own verb, the repo's, two packages', the site's, another verb. */
  const LISTING = [
    "//:task            Every project's task",
    "//:repo:task       The repo's",
    "//apps/web:task    The site's",
    "//packages/icons:task   The icons'",
    "//packages/tokens:task  The tokens'",
    "//apps/web:other   Another verb",
  ].join("\n");

  test("runs every project's task, never the root's own, with the verb's flags", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe(
      [
        "tasks ls --all --no-header",
        "run --quiet //:repo:task --check",
        "run --quiet //apps/web:task --check",
        "run --quiet //packages/icons:task --check",
        "run --quiet //packages/tokens:task --check",
        "",
      ].join("\n"),
    );
  });

  test("runs the named blocks and groups, with typed paths made full", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      {
        env: { usage_block: "repo packages", usage_paths: "a.md /b.md" },
        args: ["task"],
        shell: BASH,
      },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log").split("\n").slice(1)).toEqual([
      `run --quiet //:repo:task -- ${run.dir}/a.md /b.md`,
      `run --quiet //packages/icons:task -- ${run.dir}/a.md /b.md`,
      `run --quiet //packages/tokens:task -- ${run.dir}/a.md /b.md`,
      "",
    ]);
  });

  test("a --block that names no project fails, naming the ones there are", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "repo wbe" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("error: --block wbe names no project; one of: apps icons");
    expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
  });

  test("a project named twice, or with its group, runs once", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "icons packages icons" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log").split("\n").slice(1)).toEqual([
      "run --quiet //packages/icons:task",
      "run --quiet //packages/tokens:task",
      "",
    ]);
  });

  test("a --block with no task for the verb fails, rather than running nothing", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "web icons" }, args: ["other"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toBe("error: --block icons has no other task\n");
    expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
  });

  test("serve --block manage says how the Site manager starts", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//apps/web:serve  The site\n//tools/manage:test  Its tests" } },
      { env: { usage_block: "manage" }, args: ["serve"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toBe(
      "error: --block manage has no serve task: the Site manager starts with `manage`\n",
    );
  });

  test("a SARIF folder is passed on in full, since each project runs in its own folder", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//:repo:task  The repo's" } },
      { env: { usage_sarif_dir: "sarif" }, args: ["task"], shell: BASH },
    );
    expect(readIn(run.dir, "mise.log")).toContain(
      `run --quiet //:repo:task --sarif-dir ${run.dir}/sarif`,
    );
  });

  test("serve serves the site unless told otherwise, and named servers run side by side", () => {
    const servers = [
      "//apps/api:serve   The Worker",
      "//apps/web:serve   The site",
      "//apps/web:build   Another verb",
    ].join("\n");
    const site = runTask(TASK, { mise: { out: servers } }, { args: ["serve"], shell: BASH });
    expect(site.code).toBe(0);
    expect(readIn(site.dir, "mise.log").split("\n").slice(1)).toEqual([
      "run --quiet //apps/web:serve",
      "",
    ]);
    const both = runTask(
      TASK,
      { mise: { out: servers } },
      { env: { usage_block: "api web" }, args: ["serve"], shell: BASH },
    );
    expect(both.code).toBe(0);
    expect(readIn(both.dir, "mise.log").split("\n").slice(1).toSorted()).toEqual([
      "",
      "run --quiet //apps/api:serve",
      "run --quiet //apps/web:serve",
    ]);
  });

  test("a server that sets the terminal up is not stopped, and stopping serve stops it", () => {
    // Under a terminal, as `mise run serve` is: the fake server ignores hangups and sets the
    // terminal up (as wrangler dev does), then runs until stopped. It must get to run, and must
    // be gone (or only waiting to be reaped) once serve is stopped.
    const server = [
      "#!/bin/bash",
      'if [ "$1" = tasks ]; then echo "//apps/web:serve  The site"; exit 0; fi',
      "trap '' HUP",
      'echo $$ > "$PWD/server.pid"',
      "stty -echo </dev/tty 2>/dev/null",
      'echo set > "$PWD/server.tty"',
      "while :; do sleep 0.1; done",
    ].join("\n");
    const drive = [
      `${BASH} ${TASK} serve & v=$!`,
      "for i in $(seq 50); do [ -s server.tty ] && break; sleep 0.1; done",
      'echo "tty: $(cat server.tty 2>/dev/null || echo never)"',
      "kill -TERM $v 2>/dev/null; wait $v",
      // Up to five seconds for the server to go, so a loaded machine doesn't see it mid-stop.
      "pid=$(cat server.pid 2>/dev/null)",
      'for i in $(seq 50); do state=$(ps -o stat= -p "${pid:-0}" | tr -d " "); case "${state:-gone}" in gone | Z*) break ;; esac; sleep 0.1; done',
      'echo "server: ${state:-gone}"',
      'kill -KILL "${pid:-0}" 2>/dev/null; true',
    ].join("\n");
    const dir = tempDir({ "bin/mise": server, "drive.sh": drive });
    chmodSync(join(dir, "bin/mise"), 0o755);
    mkdirSync(join(dir, ".mise/lib"), { recursive: true });
    for (const file of [TASK, ".mise/lib/task.sh"]) copyFileSync(join(REPO, file), join(dir, file));
    // A pseudo-terminal: util-linux's script and the BSD one (macOS) take their command apart.
    const args =
      process.platform === "linux"
        ? ["-qec", `${BASH} drive.sh`, "/dev/null"]
        : ["-q", "/dev/null", BASH, "drive.sh"];
    // Stdin is /dev/null, not Node's pipe: that pipe is a socket, and the BSD script stops at
    // once when asked for a socket's terminal settings ("Operation not supported on socket").
    const run = spawnSync("script", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20_000,
      env: { PATH: `${join(dir, "bin")}:${process.env["PATH"]}`, HOME: dir, TERM: "dumb" },
    });
    // The pseudo-terminal comes from the `script` command: say so when it isn't installed.
    expect({ script: run.error?.message ?? "installed" }).toEqual({ script: "installed" });
    // Both streams go in, so a failure shows what script said on stderr.
    expect({ stdout: run.stdout, stderr: run.stderr }).toMatchObject({
      stdout: expect.stringContaining("tty: set"),
    });
    expect({ stdout: run.stdout, stderr: run.stderr }).toMatchObject({
      stdout: expect.stringMatching(/server: (?:gone|Z)/u),
    });
  });

  test("a server that fails at once stops the others, and serve fails", () => {
    expect(
      served([
        'if [ "$3" = //apps/api:serve ]; then exit 1; fi',
        'echo $$ > "$PWD/server.pid"',
        "while :; do sleep 0.1; done",
      ]),
    ).toEqual({ code: 1, signal: null, server: "gone" });
  });

  test("a server that ignores being asked to stop is killed", () => {
    expect(
      served([
        'if [ "$3" = //apps/api:serve ]; then sleep 0.5; exit 0; fi',
        "trap '' TERM",
        'echo $$ > "$PWD/server.pid"',
        "while :; do sleep 0.1; done",
      ]),
    ).toEqual({ code: 0, signal: null, server: "gone" });
  });

  test("setup's once-only mark sits in a folder of the run's own, gone when it ends", () => {
    const mise = [
      "#!/bin/bash",
      'if [ "$1" = tasks ]; then echo "//:repo:setup  The repo\'s"; exit 0; fi',
      'echo "$NODE_SETUP_ONCE" > "$HOME/mark.txt"',
      ': > "$NODE_SETUP_ONCE"',
    ].join("\n");
    const dir = tempDir({ "bin/mise": mise });
    chmodSync(join(dir, "bin/mise"), 0o755);
    mkdirSync(join(dir, ".mise/lib"), { recursive: true });
    for (const file of [TASK, ".mise/lib/task.sh"]) copyFileSync(join(REPO, file), join(dir, file));
    const run = spawnSync(BASH, [TASK, "setup"], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:${process.env["PATH"]}`, HOME: dir, TMPDIR: dir },
    });
    expect({ code: run.status, stderr: run.stderr }).toEqual({ code: 0, stderr: "" });
    const mark = readIn(dir, "mark.txt").trim();
    expect(mark).toMatch(new RegExp(`^${dir}/markurtz-setup\\.[A-Za-z0-9]{6}/node$`, "u"));
    expect(existsSync(join(mark, ".."))).toBe(false);
  });

  test("fails when a project's task fails, after running the rest", () => {
    const run = runTask(
      TASK,
      {
        mise: {
          out: "//:repo:task  The repo's\n//apps/web:task  The site's",
          codeFor: { run: 1 },
        },
      },
      { args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(1);
    expect(readIn(run.dir, "mise.log").split("\n").slice(1)).toEqual([
      "run --quiet //:repo:task",
      "run --quiet //apps/web:task",
      "",
    ]);
  });
});
