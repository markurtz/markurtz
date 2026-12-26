// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The bulk bar: with pictures selected, one action for all of them, as the stage allows: Tick and
 * Untick in Choose; Words, Tags, Place and Time in Fill in. It is pinned to the foot of the panel,
 * just above Changes and Publish, while anything is selected; a tool opens above it. Its buttons
 * say their words; how selecting works is its info hover.
 *
 * Place and Time are the places' own tools, handed in drawn.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "../kit/icons.tsx";
import { Tip } from "../kit/parts.tsx";
import type { OnEdit } from "./Cells.tsx";
import { leafOf, TagPicker } from "./Tags.tsx";
import type { BulkTool } from "./parts.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The bulk bar. */
export const Bulk = ({
  stage,
  ids,
  tool,
  onTool,
  onEdit,
  onTick,
  onClear,
  place,
  shift,
  wantsAlt,
  worded = 0,
  ticks,
}: {
  /** Choose ticks and unticks; Fill in edits. */
  readonly stage: "choose" | "fill";
  /** The pictures selected. */
  readonly ids: readonly string[];
  /** The tool open, if one is. */
  readonly tool: BulkTool | undefined;
  readonly onTool: (tool: BulkTool | undefined) => void;
  readonly onEdit: OnEdit;
  readonly onTick: (on: boolean) => void;
  readonly onClear: () => void;
  /** Set place for the pictures, drawn: it closes the tool when it is done. */
  readonly place?: ReactNode;
  /** Shift time for the pictures, drawn. */
  readonly shift?: ReactNode;
  readonly wantsAlt: boolean;
  /** How many of the pictures selected have words already: Words says it replaces them. */
  readonly worded?: number;
  readonly ticks: boolean;
}) => {
  const close = (): void => onTool(undefined);
  const tools: { tool: BulkTool; icon: IconName; label: string }[] =
    stage === "choose"
      ? []
      : [
          ...(wantsAlt ? [{ tool: "words" as const, icon: "text" as const, label: W.words }] : []),
          { tool: "tags", icon: "tag", label: W.tags },
          ...(place ? [{ tool: "place" as const, icon: "pin" as const, label: W.place }] : []),
          ...(shift ? [{ tool: "shift" as const, icon: "clock" as const, label: W.time }] : []),
        ];
  return (
    <section className="pw-bulk" aria-label={W.selected(ids.length)}>
      {tool === "words" ? (
        <TextTool
          label={W.wordsFor(ids.length)}
          warn={worded ? W.wordsOver(worded) : undefined}
          onApply={(text) => {
            onEdit(W.wordsFor(ids.length), { set: { alt: text } });
            close();
          }}
          onCancel={close}
        />
      ) : null}
      {tool === "tags" ? (
        <Drawn tool="tags" onClose={close}>
          <TagPicker
            label={W.tagFor(ids.length)}
            onPick={(tag) => {
              onEdit(W.tagAdded(leafOf(tag)), { add: [tag] });
              close();
            }}
          />
        </Drawn>
      ) : null}
      {tool === "place" && place ? (
        <Drawn tool="place" onClose={() => onTool(undefined)}>
          {place}
        </Drawn>
      ) : null}
      {tool === "shift" && shift ? (
        <Drawn tool="shift" onClose={() => onTool(undefined)}>
          {shift}
        </Drawn>
      ) : null}
      <div className="pw-bulk-bar">
        <b>{W.selected(ids.length)}</b>
        <Tip text={W.selectHow} />
        <span className="pw-bar-gap" />
        {tools.map((t) => (
          <button
            key={t.tool}
            type="button"
            className="pw-tool inv"
            aria-pressed={tool === t.tool}
            data-tool={t.tool}
            onClick={() => onTool(tool === t.tool ? undefined : t.tool)}
          >
            <Icon name={t.icon} />
            <span className="pw-tool-words">{t.label}</span>
          </button>
        ))}
        {ticks && stage === "choose" ? (
          <>
            <button type="button" className="pw-tool inv" onClick={() => onTick(true)}>
              <Icon name="check" />
              <span className="pw-tool-words">{W.tick}</span>
            </button>
            <button type="button" className="pw-tool inv" onClick={() => onTick(false)}>
              <Icon name="off" />
              <span className="pw-tool-words">{W.untick}</span>
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="pw-tool inv"
          title={`${W.clearSelection} (Esc)`}
          onClick={onClear}
        >
          <Icon name="close" />
          <span className="pw-tool-words">{W.clear}</span>
        </button>
      </div>
    </section>
  );
};

/**
 * A tool handed in drawn. Escape in it closes it alone, the selection kept, and focus goes back
 * to its button in the bar.
 */
const Drawn = ({
  tool,
  onClose,
  children,
}: {
  readonly tool: BulkTool;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => {
  const box = useRef<HTMLDivElement>(null);
  useToolEscape(box, tool, onClose);
  return (
    <div ref={box} className="pw-bulk-tool">
      {children}
    </div>
  );
};

/** Escape from anywhere in a tool's box closes it, the focus back on the button that opened it. */
const useToolEscape = (
  box: { readonly current: HTMLElement | null },
  tool: BulkTool,
  onClose: () => void,
): void => {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const at = box.current;
    /* v8 ignore next -- a guard: the box is drawn before its effect runs */
    if (!at) return undefined;
    const key = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      const bar = at.parentElement;
      close.current();
      bar?.querySelector<HTMLElement>(`[data-tool="${tool}"]`)?.focus();
    };
    at.addEventListener("keydown", key);
    return () => at.removeEventListener("keydown", key);
  }, [box, tool]);
};

/** A tool that takes a line of text: words for all. */
const TextTool = ({
  label,
  warn,
  onApply,
  onCancel,
}: {
  readonly label: string;
  /** What applying it costs, said under the box before it is pressed. */
  readonly warn: string | undefined;
  readonly onApply: (text: string) => void;
  readonly onCancel: () => void;
}) => {
  const id = useId();
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  // From the box or from Apply: Escape closes the tool, not the selection behind it.
  useToolEscape(form, "words", onCancel);
  const apply = (): void => {
    if (text.trim()) onApply(text.trim());
  };
  return (
    <form
      ref={form}
      className="pw-bulk-tool"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <label htmlFor={id} className="vh">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={warn ? `${id}-warn` : undefined}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by its button, to type in
        autoFocus
        placeholder={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="pw-apply" disabled={!text.trim()}>
        {W.apply}
      </button>
      {warn ? (
        <small id={`${id}-warn`} className="pw-bulk-warn">
          {warn}
        </small>
      ) : null}
    </form>
  );
};
