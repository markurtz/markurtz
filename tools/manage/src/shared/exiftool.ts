// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One long-running exiftool (`-stay_open`), shared by every command of a run: starting exiftool
 * takes longer than most of what it is asked, so a run of a thousand files starts it once.
 *
 * Commands go one at a time. Each ends with `-execute<n>`, and exiftool marks the end of its
 * answer with `{ready<n>}` on stdout and, through `-echo4`, the same on stderr. A command that
 * takes too long stops its exiftool, and one that stopped starts again for the next command.
 * Arguments that would break that framing (a bare `--`, which makes the mark a file name, or
 * exiftool's own `-execute`, `-stay_open` and `-@`) are refused before anything is sent; anything
 * else exiftool cannot answer is caught by the time limit. Where reading many files is the work
 * (the media app), {@link ExifTools} keeps a few running and gives each command to the least
 * busy, so reading uses more than one core.
 *
 * @module
 */

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { checkStop, type Job } from "./job.ts";
import { pool } from "./pool.ts";

/** What exiftool printed for one command. */
export interface Answer {
  readonly out: string;
  readonly err: string;
}

/** One argument as an argfile line: a value with a line break or a backslash goes as a C string. */
export const argLine = (arg: string): string =>
  // An argfile reads a line that starts with # as a comment or a directive, and trims a line's
  // ends: such a value goes as a C string too, so it arrives as it was given.
  /[\n\r\\]|^#|^\s|\s$/.test(arg)
    ? `#[CSTR]${arg.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\r", "\\r")}`
    : arg;

/** An argument that would end or reshape the command it is in, so its end mark never comes. */
const breaksFraming = (arg: string): boolean =>
  arg === "--" || /^-(execute|stay_open|@|common_args)/i.test(arg);

/** How long one command may take before its exiftool is taken for stuck: a film's write is long. */
export const COMMAND_MS = 10 * 60_000;

/**
 * A running exiftool that takes commands one at a time. One that stops (or is stopped for taking
 * too long) fails the command it was on, and the next command starts it again.
 */
export class ExifTool {
  private proc!: ChildProcessWithoutNullStreams;
  private out = "";
  private err = "";
  private next = 0;
  private waiting: { id: string; done: (a: Answer) => void; fail: (e: Error) => void } | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private ended: Error | undefined;
  /** Set by close: nothing starts it again. */
  private closed = false;
  private readonly bin: string;
  private readonly limitMs: number;

  /** @param limitMs How long one command may take before exiftool is stopped and started again. */
  constructor(bin = "exiftool", limitMs = COMMAND_MS) {
    this.bin = bin;
    this.limitMs = limitMs;
    this.start();
  }

  /** Starts the program, fresh: what an earlier one printed is gone with it. */
  private start(): void {
    const proc = spawn(this.bin, ["-stay_open", "True", "-@", "-"], { stdio: "pipe" });
    this.proc = proc;
    this.out = "";
    this.err = "";
    this.ended = undefined;
    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");
    // What a stopped program still prints belongs to no command that is waiting now.
    proc.stdout.on("data", (d: string) => {
      if (this.proc !== proc) return;
      this.out += d;
      this.settle();
    });
    proc.stderr.on("data", (d: string) => {
      if (this.proc !== proc) return;
      this.err += d;
      this.settle();
    });
    // Only this program's end counts: one stopped and replaced may still say it ended.
    const end = (e: Error): void => {
      if (this.proc !== proc) return;
      this.ended ??= e;
      this.waiting?.fail(e);
      this.waiting = undefined;
    };
    proc.on("error", (e) => end(new Error(`exiftool could not start: ${e.message}`)));
    // Writing to a program that has stopped fails with EPIPE; its exit, which always follows,
    // fails the command it was on, so the write's own error has nothing to add.
    /* v8 ignore next -- only when the program stops between two writes */
    proc.stdin.on("error", () => undefined);
    proc.on("exit", (code) => end(new Error(`exiftool stopped (exit ${code ?? "signal"})`)));
  }

  /** Hands back the answer once both streams have marked its end. */
  private settle(): void {
    const w = this.waiting;
    if (!w) return;
    // The mark ends its line, and its number is one no file's own text could guess.
    const mark = new RegExp(`\\{ready${w.id}\\}\\r?\\n`);
    const o = mark.exec(this.out);
    const e = mark.exec(this.err);
    if (!o || !e) return;
    const answer = { out: this.out.slice(0, o.index), err: this.err.slice(0, e.index) };
    this.out = this.out.slice(o.index + o[0].length);
    this.err = this.err.slice(e.index + e[0].length);
    this.waiting = undefined;
    w.done(answer);
  }

  /** How many commands it works on at once. */
  get lanes(): number {
    return 1;
  }

  /**
   * The files a `-j` question still has to be asked of: all of them, for a tool that remembers
   * no answers.
   *
   * @param _args The question, without the files.
   */
  unread(_args: readonly string[], files: readonly string[]): readonly string[] {
    return files;
  }

  /** Whether its program has stopped, so its next command starts it again. */
  get stopped(): boolean {
    return this.ended !== undefined;
  }

  /** Runs one command, after any before it. One given after close is refused. */
  run(args: readonly string[]): Promise<Answer> {
    const bad = args.find(breaksFraming);
    if (bad !== undefined) {
      return Promise.reject(new Error(`exiftool can't be given "${bad}" here`));
    }
    if (this.closed) return Promise.reject(this.ended ?? new Error("exiftool stopped (closed)"));
    const turn = this.chain.then(
      () =>
        new Promise<Answer>((resolve, reject) => {
          if (this.ended) {
            // Closed while this waited its turn behind one that stopped it: it stays stopped.
            if (this.closed) {
              reject(this.ended);
              return;
            }
            this.start();
          }
          this.next += 1;
          // A number of this command's own, with a part drawn by chance: text in a file that
          // looks like an end mark never ends an answer early.
          const id = `${randomInt(100_000_000, 1_000_000_000)}${this.next}`;
          const proc = this.proc;
          // Cleared once the command is answered or failed: firing means it is still waiting.
          const timer = setTimeout(() => {
            this.waiting = undefined;
            reject(
              new Error(
                `exiftool took over ${Math.round(this.limitMs / 1000)}s on one command, so it was stopped`,
              ),
            );
            this.ended ??= new Error("exiftool stopped (too slow)");
            proc.kill("SIGKILL");
          }, this.limitMs);
          this.waiting = {
            id,
            done: (answer) => {
              clearTimeout(timer);
              resolve(answer);
            },
            fail: (error) => {
              clearTimeout(timer);
              reject(error);
            },
          };
          const lines = [...args.map(argLine), "-echo4", `{ready${id}}`, `-execute${id}`];
          proc.stdin.write(`${lines.join("\n")}\n`);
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
    this.closed = true;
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
  constructor(bin = "exiftool", count = 1, limitMs = COMMAND_MS) {
    super(bin, limitMs);
    const n = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
    this.more = Array.from({ length: n - 1 }, () => new ExifTool(bin, limitMs));
    this.busy = Array.from({ length: n }, () => 0);
  }

  override get lanes(): number {
    return this.busy.length;
  }

  /** Lane i's exiftool: this one's own first. */
  private lane(i: number): ExifTool {
    return i === 0 ? this : (this.more[i - 1] as ExifTool);
  }

  override async run(args: readonly string[]): Promise<Answer> {
    // The least busy, and among those one still running: a stopped one starts again when it
    // must, not because it answers fastest (by failing).
    const least = Math.min(...this.busy);
    const free = [...this.busy.keys()].filter((k) => this.busy[k] === least);
    const i = free.find((k) => !this.lane(k).stopped) ?? (free[0] as number);
    this.busy[i] = (this.busy[i] as number) + 1;
    try {
      return await (i === 0 ? super.run(args) : this.lane(i).run(args));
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
 * batches when the job is stopped. Its progress counts the files it has to ask of: one whose
 * answer the tool remembers takes no time, and no part of the bar.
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
  const waiting = new Set(tool.unread(args, files));
  let done = 0;
  await pool([...batches.keys()], tool.lanes, async (n) => {
    checkStop(job);
    const batch = batches[n] as readonly string[];
    rows[n] = await tool.json<T>([...args, ...batch]);
    done += batch.filter((f) => waiting.has(f)).length;
    job.progress?.(done, waiting.size, label);
  });
  checkStop(job);
  return rows.flat();
};
