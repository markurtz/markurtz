// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * How a command talks. On a terminal: a live progress bar and a status line naming the current
 * file, on stderr, then the summary. Piped: plain lines. `--json`: one JSON result and nothing
 * else on stdout. `--quiet`: only the summary.
 *
 * @module
 */

/** Somewhere to write: process.stdout and process.stderr, or a test's stand-in. */
export interface Sink {
  write(text: string): unknown;
  readonly isTTY?: boolean;
  readonly columns?: number;
}

/** What every command says how to print. */
export interface OutputMode {
  readonly json: boolean;
  readonly quiet: boolean;
}

/** The exit codes every command uses. */
export const EXIT = { ok: 0, failed: 1, usage: 2, unanswered: 3 } as const;

/** A progress bar over a known number of steps, drawn only on a terminal. */
export interface Progress {
  /** Marks one step done, naming what it was working on. */
  tick(label: string): void;
  /** Clears the bar. */
  done(): void;
}

const BAR = 24;

/** The printer for one run of a command. */
export class Output {
  readonly mode: OutputMode;
  private readonly out: Sink;
  private readonly err: Sink;

  constructor(mode: OutputMode, out: Sink = process.stdout, err: Sink = process.stderr) {
    this.mode = mode;
    this.out = out;
    this.err = err;
  }

  /** Whether lines meant for a person are printed: not with --json or --quiet. */
  get chatty(): boolean {
    return !this.mode.json && !this.mode.quiet;
  }

  /** A line of detail, left out with --json and --quiet. */
  line(text = ""): void {
    if (this.chatty) this.out.write(`${text}\n`);
  }

  /** The summary: printed unless --json. */
  summary(text: string): void {
    if (!this.mode.json) this.out.write(`${text}\n`);
  }

  /** The one JSON result, with --json. */
  result(value: unknown): void {
    if (this.mode.json) this.out.write(`${JSON.stringify(value, undefined, 2)}\n`);
  }

  /** A warning or an error, on stderr whatever the mode. */
  error(text: string): void {
    this.err.write(`${text}\n`);
  }

  /**
   * The printer for a command run inside this one: the same, but with --json it prints nothing,
   * so the run still prints one JSON result.
   */
  nested(): Output {
    return this.mode.json
      ? new Output({ json: true, quiet: true }, { write: () => true }, this.err)
      : this;
  }

  /** A progress bar over `total` steps: drawn on a terminal, silent otherwise. */
  progress(total: number, verb: string): Progress {
    if (!this.err.isTTY || !this.chatty || total === 0) return { tick: () => {}, done: () => {} };
    let n = 0;
    const width = Math.max(40, this.err.columns ?? 80);
    const draw = (label: string): void => {
      const filled = Math.round((n / total) * BAR);
      const bar = `[${"#".repeat(filled)}${"-".repeat(BAR - filled)}] ${n}/${total} ${verb} `;
      const room = width - bar.length - 1;
      const name = label.length > room ? `…${label.slice(label.length - room + 1)}` : label;
      this.err.write(`\r\u001B[2K${bar}${name}`);
    };
    draw("");
    return {
      tick: (label) => {
        n += 1;
        draw(label);
      },
      done: () => this.err.write("\r\u001B[2K"),
    };
  }
}

/** A list as words: `A`, `A and B`, `A, B and C`. */
export const andList = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** A count with its noun: "1 file", "3 files". */
export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;
