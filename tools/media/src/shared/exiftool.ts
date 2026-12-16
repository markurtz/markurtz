// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * One long-running exiftool (`-stay_open`), shared by every command of a run: starting exiftool
 * takes longer than most of what it is asked, so a run of a thousand files starts it once.
 *
 * Commands go one at a time. Each ends with `-execute<n>`, and exiftool marks the end of its
 * answer with `{ready<n>}` on stdout and, through `-echo4`, the same on stderr.
 *
 * @module
 */

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";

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
