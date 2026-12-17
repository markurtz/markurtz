// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One long-running exiftool (`-stay_open`), shared by every command of a run: starting exiftool
 * takes longer than most of what it is asked, so a run of a thousand files starts it once.
 *
 * Commands go one at a time. Each ends with `-execute<n>`, and exiftool marks the end of its
 * answer with `{ready<n>}` on stdout and, through `-echo4`, the same on stderr. Where reading many
 * files is the work (the media app), {@link ExifTools} keeps a few running and gives each command
 * to the least busy, so reading uses more than one core.
 *
 * @module
 */

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { checkStop, type Job } from "./job.ts";
import { pool } from "./pool.ts";

/** What exiftool printed for one command. */
export interface Answer {
  readonly out: string;
  readonly err: string;
}

/** One argument as an argfile line: a value with a line break or a backslash goes as a C string. */
export const argLine = (arg: string): string =>
  /[\n\r\\]/.test(arg)
    ? `#[CSTR]${arg.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\r", "\\r")}`
    : arg;

/** A running exiftool that takes commands one at a time. */
export class ExifTool {
  private readonly proc: ChildProcessWithoutNullStreams;
  private out = "";
  private err = "";
  private next = 0;
  private waiting: { id: number; done: (a: Answer) => void; fail: (e: Error) => void } | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private ended: Error | undefined;

  constructor(bin = "exiftool") {
    this.proc = spawn(bin, ["-stay_open", "True", "-@", "-"], { stdio: "pipe" });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stderr.setEncoding("utf8");
    this.proc.stdout.on("data", (d: string) => {
      this.out += d;
      this.settle();
    });
    this.proc.stderr.on("data", (d: string) => {
      this.err += d;
      this.settle();
    });
    const end = (e: Error): void => {
      this.ended ??= e;
      this.waiting?.fail(e);
      this.waiting = undefined;
    };
    this.proc.on("error", (e) => end(new Error(`exiftool could not start: ${e.message}`)));
    // Writing to a program that has stopped fails with EPIPE; its exit, which always follows,
    // fails the command it was on, so the write's own error has nothing to add.
    /* v8 ignore next -- only when the program stops between two writes */
    this.proc.stdin.on("error", () => undefined);
    this.proc.on("exit", (code) => end(new Error(`exiftool stopped (exit ${code ?? "signal"})`)));
  }

  /** Hands back the answer once both streams have marked its end. */
  private settle(): void {
    const w = this.waiting;
    if (!w) return;
    const mark = `{ready${w.id}}`;
    const o = this.out.indexOf(mark);
    const e = this.err.indexOf(mark);
    if (o === -1 || e === -1) return;
    const answer = { out: this.out.slice(0, o), err: this.err.slice(0, e) };
    this.out = this.out.slice(o + mark.length).replace(/^\r?\n/, "");
    this.err = this.err.slice(e + mark.length).replace(/^\r?\n/, "");
    this.waiting = undefined;
    w.done(answer);
  }

  /** How many commands it works on at once. */
  get lanes(): number {
    return 1;
  }

  /** Runs one command, after any before it. */
  run(args: readonly string[]): Promise<Answer> {
    const turn = this.chain.then(
      () =>
        new Promise<Answer>((done, fail) => {
          if (this.ended) {
            fail(this.ended);
            return;
          }
          this.next += 1;
          const id = this.next;
          this.waiting = { id, done, fail };
          const lines = [...args.map(argLine), "-echo4", `{ready${id}}`, `-execute${id}`];
          this.proc.stdin.write(`${lines.join("\n")}\n`);
        }),
    );
    this.chain = turn.catch(() => undefined);
    return turn;
  }

  /** Runs one command and parses its `-j` answer. */
  async json<T>(args: readonly string[]): Promise<T[]> {
    const { out } = await this.run(["-j", ...args]);
    return out.trim() ? (JSON.parse(out) as T[]) : [];
  }

  /** Stops exiftool once every command has had its answer. */
  async close(): Promise<void> {
    await this.chain;
    if (this.ended) return;
    const exited = new Promise<void>((done) => this.proc.once("exit", () => done()));
    this.proc.stdin.end("-stay_open\nFalse\n");
    await exited;
  }
}

/**
 * A few running exiftools as one: each command goes to the one with the fewest waiting, so
 * commands given together run side by side. A command still runs after any its caller awaited.
 */
export class ExifTools extends ExifTool {
  private readonly more: readonly ExifTool[];
  /** Commands given to each, the first being this one's own, not yet answered. */
  private readonly busy: number[];

  /** @param count How many to keep running: at least one. */
  constructor(bin = "exiftool", count = 1) {
    super(bin);
    const n = Math.max(1, Math.floor(count));
    this.more = Array.from({ length: n - 1 }, () => new ExifTool(bin));
    this.busy = Array.from({ length: n }, () => 0);
  }

  override get lanes(): number {
    return this.busy.length;
  }

  override async run(args: readonly string[]): Promise<Answer> {
    const i = this.busy.indexOf(Math.min(...this.busy));
    this.busy[i] = (this.busy[i] as number) + 1;
    try {
      return await (i === 0 ? super.run(args) : (this.more[i - 1] as ExifTool).run(args));
    } finally {
      this.busy[i] = (this.busy[i] as number) - 1;
    }
  }

  override async close(): Promise<void> {
    await Promise.all([super.close(), ...this.more.map((t) => t.close())]);
  }
}

/** How many files go to one command when many are read: small enough to show steady progress. */
export const BATCH = 50;

/**
 * Asks one `-j` question of many files, a batch to a command and as many batches at once as the
 * tool has lanes. After each batch it reports how many files are done, and it stops between
 * batches when the job is stopped.
 *
 * @param args The question, without the files.
 * @returns Every row exiftool gave, in the files' order.
 */
export const askAll = async <T>(
  tool: ExifTool,
  args: readonly string[],
  files: readonly string[],
  job: Job = {},
  label = "Reading files",
): Promise<T[]> => {
  const batches: (readonly string[])[] = [];
  for (let i = 0; i < files.length; i += BATCH) batches.push(files.slice(i, i + BATCH));
  const rows: T[][] = [];
  let done = 0;
  await pool([...batches.keys()], tool.lanes, async (n) => {
    checkStop(job);
    const batch = batches[n] as readonly string[];
    rows[n] = await tool.json<T>([...args, ...batch]);
    done += batch.length;
    job.progress?.(done, files.length, label);
  });
  checkStop(job);
  return rows.flat();
};
