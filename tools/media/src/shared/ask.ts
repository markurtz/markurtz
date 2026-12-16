// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Asking before a change: `--dry-run` only looks, `--yes` goes ahead, and otherwise the person at
 * the terminal answers. With no one there to answer, the command stops with exit code 3.
 *
 * @module
 */

import { createInterface } from "node:readline/promises";
import type { Context } from "./args.ts";

/** A question no one was there to answer: exit code 3. */
export class Unanswered extends Error {}

/**
 * Whether to make the change just shown.
 *
 * @param ctx The command's context.
 * @param question The question, such as `Make it?`.
 * @returns True to go ahead; false for `--dry-run` or a no.
 * @throws Unanswered when there is no one to ask.
 */
export const goAhead = async (ctx: Context, question: string): Promise<boolean> => {
  if (ctx.flags["dry-run"] === true) return false;
  if (ctx.flags["yes"] === true) return true;
  const answer = await ctx.ask?.(question);
  if (answer === undefined)
    throw new Unanswered(
      `${question} There is no one to answer: add --yes to go ahead, or --dry-run to only look`,
    );
  return answer;
};

/* v8 ignore start -- needs a person at a terminal */
/** Asks at the terminal, on stderr; undefined when stdin is not a terminal. */
export const terminalAsk = async (question: string): Promise<boolean | undefined> => {
  if (!process.stdin.isTTY) return undefined;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(?:es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
};
/* v8 ignore stop */
