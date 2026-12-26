// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A gallery page's words (its intro, a section's text, a text block or a note) as the portal shows
 * them: the little Markdown a note needs, made into elements, never into HTML, so nothing in a
 * gallery.json can add markup. Paragraphs split at a blank line, a line break stays one, and
 * `**strong**`, `*emphasis*` or `_emphasis_` and links to other sites (https or mailto) are kept;
 * anything else reads as written.
 *
 * @module
 */

/** One run of inline Markdown: strong, emphasis, a link, or plain words. */
const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|(?<!\w)_(.+?)_(?!\w)|\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)/g;

/** Whether a link may be followed from a gallery: other sites over https, and mail. */
const safeHref = (href: string): boolean => /^(?:https:\/\/|mailto:)/i.test(href);

/** One line's words with their inline Markdown made into elements. */
const inline = (text: string): (string | Node)[] => {
  const out: (string | Node)[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const [, strong, em, under, label, href] = m;
    if (strong !== undefined) out.push(wrap("strong", strong));
    else if (em !== undefined || under !== undefined) out.push(wrap("em", em ?? under ?? ""));
    else if (label !== undefined && href !== undefined && safeHref(href)) {
      const a = document.createElement("a");
      a.href = href;
      a.rel = "noopener noreferrer";
      a.append(...inline(label));
      out.push(a);
    } else out.push(label ?? m[0]);
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== "");
};

/** An element holding some words, their own Markdown made too. */
const wrap = (tag: "strong" | "em", text: string): HTMLElement => {
  const el = document.createElement(tag);
  el.append(...inline(text));
  return el;
};

/** Some Markdown as paragraphs. */
export const paragraphs = (markdown: string): HTMLParagraphElement[] =>
  markdown
    .trim()
    .split(/\n\s*\n/)
    // Nothing but spaces makes no paragraph.
    .filter(Boolean)
    .map((block) => {
      const p = document.createElement("p");
      block.split("\n").forEach((line, i) => {
        if (i > 0) p.append(document.createElement("br"));
        p.append(...inline(line.trim()));
      });
      return p;
    });
