// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Removes whole elements, such as scripts and styles, from markup a test reads as text. It scans
// rather than using a regular expression, so a nested or broken tag can't leave part of one behind.

/** How to match a tag name. */
export interface ElementMatch {
  /** HTML: `<SCRIPT>` is `<script>`. Off for Astro source, where `<Script>` is a component. */
  readonly ignoreCase?: boolean;
}

/** Whether a character can continue a tag name, so `<scripts>` isn't `<script>`. */
const NAME_CHAR = /[\w-]/;

/**
 * The markup with every element of the given tags removed, from its opening tag to the end of its
 * closing tag; an element left open runs to the end.
 *
 * @param markup HTML or an Astro file's markup.
 * @param tags Tag names, such as `["script", "style"]`.
 */
export const withoutElements = (
  markup: string,
  tags: readonly string[],
  { ignoreCase = false }: ElementMatch = {},
): string => {
  const fold = (s: string): string => (ignoreCase ? s.toLowerCase() : s);
  let out = markup;
  for (const tag of tags) {
    const name = fold(tag);
    let at = 0;
    for (;;) {
      const text = fold(out);
      at = text.indexOf(`<${name}`, at);
      if (at < 0) break;
      if (NAME_CHAR.test(text.charAt(at + name.length + 1))) {
        at += name.length + 1;
        continue;
      }
      const close = text.indexOf(`</${name}`, at);
      const end = close < 0 ? -1 : text.indexOf(">", close);
      out = out.slice(0, at) + (end < 0 ? "" : out.slice(end + 1));
    }
  }
  return out;
};
