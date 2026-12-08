// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// hello-agentic:demo-file: `mise run hello-agentic:strip` removes this file.
"use client";

import { useId, useState } from "react";

import { analyze } from "../lib/stats";

/** A textarea whose words, characters, lines and most common words update as you type. */
export function TextStats({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial);
  const id = useId();
  const stats = analyze(text, 5);
  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Text statistics</h2>
      <label htmlFor={`${id}-text`}>Text to analyze</label>
      <textarea
        id={`${id}-text`}
        rows={6}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <dl>
        <dt>Words</dt>
        <dd data-testid="words">{stats.words}</dd>
        <dt>Characters</dt>
        <dd data-testid="chars">{stats.chars}</dd>
        <dt>Lines</dt>
        <dd data-testid="lines">{stats.lines}</dd>
      </dl>
      <h3>Most common words</h3>
      <ol aria-label="Most common words">
        {stats.topWords.map(([word, count]) => (
          <li key={word}>
            {word}: {count}
          </li>
        ))}
      </ol>
    </section>
  );
}
