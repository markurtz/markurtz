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

/** Bold, italic (either mark) and a link, the first that starts earliest. */
const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|_(.+?)_|\[([^\]]+)\]\(([^)\s]+)\)/;

/** A paragraph's text as React nodes, its marks drawn. */
export const inline = (text: string): ReactNode[] => {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
    if (m.index) out.push(rest.slice(0, m.index));
    const [, bold, star, under, label, href] = m;
    key += 1;
    if (bold !== undefined) out.push(<strong key={key}>{inline(bold)}</strong>);
    else if (label !== undefined)
      out.push(
        // A link opens in the browser, never over the app.
        <a key={key} href={href} target="_blank" rel="noreferrer">
          {inline(label)}
        </a>,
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
