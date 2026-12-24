// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The bulk bar: with several pictures selected, one edit for all of them: Words, Tags, Place,
 * Shift time, and Tick or Leave off. It sits at the foot of the views; a tool opens above it. At
 * the Panel width its tools are icons, their words on hover.
 *
 * Place and Shift time are the Time and place view's own tools, handed in drawn.
 *
 * @module
 */

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useDock } from "../kit/dock.ts";
import { Icon, type IconName } from "../kit/icons.tsx";
import { type OnEdit, parseTag, type TagGroup } from "./Cells.tsx";
import type { BulkTool } from "./parts.tsx";
import { WORKSPACE_WORDS as W } from "./words.ts";

/** The bulk bar. */
export const Bulk = ({
  ids,
  tool,
  onTool,
  onEdit,
  onTick,
  onClear,
  place,
  shift,
  wantsAlt,
  ticks,
}: {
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
  readonly ticks: boolean;
}) => {
  const dock = useDock();
  const words = dock !== "panel";
  const close = (): void => onTool(undefined);
  const tools: { tool: BulkTool; icon: IconName; label: string }[] = [
    ...(wantsAlt ? [{ tool: "words" as const, icon: "text" as const, label: W.words }] : []),
    { tool: "tags", icon: "tag", label: W.tags },
    ...(place ? [{ tool: "place" as const, icon: "pin" as const, label: W.place }] : []),
    ...(shift ? [{ tool: "shift" as const, icon: "clock" as const, label: W.shiftTime }] : []),
  ];
  return (
    <section className="pw-bulk" aria-label={W.selected(ids.length)}>
      {tool === "words" ? (
        <TextTool
          key={ids.length}
          label={W.wordsFor(ids.length)}
          onApply={(text) => {
            onEdit(W.wordsFor(ids.length), { set: { alt: text } });
            close();
          }}
          onCancel={close}
        />
      ) : null}
      {tool === "tags" ? (
        <TextTool
          key={ids.length}
          label={W.tagFor(ids.length)}
          group="what"
          onApply={(text, group) => {
            const tag = parseTag(text, group ?? "what");
            if (tag) onEdit(W.tagAdded(tag.split("|").at(-1) ?? tag), { add: [tag] });
            close();
          }}
          onCancel={close}
        />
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
        <span className="pw-bar-gap" />
        {tools.map((t) => (
          <button
            key={t.tool}
            type="button"
            className="pw-tool inv"
            aria-pressed={tool === t.tool}
            data-tool={t.tool}
            aria-label={t.label}
            title={t.label}
            onClick={() => onTool(tool === t.tool ? undefined : t.tool)}
          >
            <Icon name={t.icon} />
            {words ? <span className="pw-tool-words">{t.label}</span> : null}
          </button>
        ))}
        {ticks ? (
          <>
            <button
              type="button"
              className="pw-tool inv"
              aria-label={W.tick}
              title={W.tick}
              onClick={() => onTick(true)}
            >
              <Icon name="check" />
              {words ? <span className="pw-tool-words">{W.tick}</span> : null}
            </button>
            <button
              type="button"
              className="pw-tool inv"
              aria-label={W.untick}
              title={W.untick}
              onClick={() => onTick(false)}
            >
              <Icon name="off" />
              {words ? <span className="pw-tool-words">{W.untick}</span> : null}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="pw-tool inv"
          aria-label={W.clearSelection}
          title={`${W.clearSelection} (Esc)`}
          onClick={onClear}
        >
          <Icon name="close" />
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
  }, [tool]);
  return (
    <div ref={box} className="pw-bulk-tool">
      {children}
    </div>
  );
};

/** A tool that takes a line of text: words for all, or a tag (its group picked or typed in front). */
const TextTool = ({
  label,
  group,
  onApply,
  onCancel,
}: {
  readonly label: string;
  /** For a tag: the group it goes in unless one is typed in front. */
  readonly group?: TagGroup;
  readonly onApply: (text: string, group?: TagGroup) => void;
  readonly onCancel: () => void;
}) => {
  const id = useId();
  const [text, setText] = useState("");
  const [into, setInto] = useState<TagGroup>(group ?? "what");
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    onCancel();
  };
  const apply = (): void => {
    if (text.trim()) onApply(text.trim(), into);
  };
  return (
    <form
      className="pw-bulk-tool"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <label htmlFor={id} className="vh">
        {label}
      </label>
      {group ? (
        <select
          aria-label={W.tagGroupOf}
          value={into}
          onKeyDown={escape}
          onChange={(e) => setInto(e.target.value as TagGroup)}
        >
          {(["what", "scene", "who"] as const).map((g) => (
            <option key={g} value={g}>
              {W[g]}
            </option>
          ))}
        </select>
      ) : null}
      <input
        id={id}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by its button, to type in
        autoFocus
        placeholder={label}
        value={text}
        onKeyDown={escape}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="pw-apply" disabled={!text.trim()}>
        {W.apply}
      </button>
    </form>
  );
};
