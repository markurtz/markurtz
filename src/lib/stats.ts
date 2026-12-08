// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// hello-agentic:demo-file: `mise run hello-agentic:strip` removes this file.

/**
 * Text statistics, the demo every surface shares.
 *
 * Words are runs of letters, digits, underscores and apostrophes, compared
 * case-insensitively: the same rule as the Python package and the Rust core, so
 * every surface gives the same numbers.
 *
 * @packageDocumentation
 */

/** Counts for one text; `topWords` is most common first, ties alphabetical. */
export interface Stats {
  /** Number of words. */
  words: number;
  /** Number of characters (Unicode code points). */
  chars: number;
  /** Number of lines, counted like Python's `str.splitlines`. */
  lines: number;
  /** The most common words with their counts. */
  topWords: [string, number][];
}

const WORD = /[\p{Alphabetic}\p{N}_']+/gu;
// Python's line boundaries include these control characters, so the rule is off here.
// oxlint-disable-next-line no-control-regex
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/g;

/**
 * Count the words, characters and lines of a text, and rank its most common words.
 *
 * @param text - The text to analyze.
 * @param top - How many of the most common words to return.
 * @returns The counts, with at most `top` words in `topWords`.
 *
 * @example
 * ```ts
 * analyze("the cat and the hat").topWords[0]; // ["the", 2]
 * ```
 */
export function analyze(text: string, top = 10): Stats {
  if (!Number.isInteger(top) || top < 0) {
    throw new RangeError(`top must be zero or more, got ${top}`);
  }
  const words = (text.match(WORD) ?? []).map((word) => word.toLowerCase());
  const counts = new Map<string, number>();
  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const topWords = [...counts.entries()]
    .toSorted(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, top);
  const breaks = text.match(LINE_BREAK)?.length ?? 0;
  // oxlint-disable-next-line no-control-regex
  const open = text.length > 0 && !/(\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029])$/u.test(text);
  return {
    words: words.length,
    chars: [...text].length,
    lines: breaks + (open ? 1 : 0),
    topWords,
  };
}
