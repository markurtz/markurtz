// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A block's words drawn as the site draws them: paragraphs, with *italic*, **bold** and
 * [links](https://…) inside. Only that much Markdown is offered for blocks, so only that much is
 * drawn; anything else shows as written.
 *
 * @module
 */

import type { ReactNode } from "react";

/**
 * Bold, italic (either mark) and a link, the first that starts earliest. Underscores inside a word
 * (`file_name_here`) are part of it, as the site reads them.
 */
const INLINE =
  /\*\*(.+?)\*\*|\*(.+?)\*|(?<![\p{L}\p{N}_])_(.+?)_(?![\p{L}\p{N}_])|\[([^\]]+)\]\(([^)\s]+)\)/u;

/** Where the site lives, for its own links written from its root (`/studio/`). */
const SITE = "https://markurtz.com";

/**
 * Where a link goes from the app: a web or mail address as written, one on the site from the
 * site's root. Anything else (`javascript:`, a bare word) is no link here.
 */
const hrefOf = (href: string): string | undefined =>
  /^(?:https?|mailto):/i.test(href)
    ? href
    : href.startsWith("/") && !href.startsWith("//")
      ? `${SITE}${href}`
      : undefined;

/** A paragraph's text as React nodes, its marks drawn. */
export const inline = (text: string): ReactNode[] => {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
    if (m.index) out.push(rest.slice(0, m.index));
    const [, bold, star, under, label, href] = m;
    key += 1;
    const to = hrefOf(href ?? "");
    if (bold !== undefined) out.push(<strong key={key}>{inline(bold)}</strong>);
    else if (label !== undefined)
      out.push(
        to ? (
          // A link opens in the browser, never over the app.
          <a key={key} href={to} target="_blank" rel="noreferrer">
            {inline(label)}
          </a>
        ) : (
          <span key={key}>{inline(label)}</span>
        ),
      );
    else out.push(<em key={key}>{inline(star ?? (under as string))}</em>);
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest) out.push(rest);
  return out;
};

/** A block's words: a paragraph for each run of lines between blank lines. */
export const Markdown = (props: { readonly text: string }) => (
  <div className="page-words">
    {props.text
      .split(/\n\s*\n/)
      .map((para) => para.trim().replaceAll(/\s*\n\s*/g, " "))
      .filter(Boolean)
      .map((para, i) => (
        // Paragraphs of one block keep their order; their place is their key.
        // oxlint-disable-next-line react/no-array-index-key
        <p key={i}>{inline(para)}</p>
      ))}
  </div>
);
