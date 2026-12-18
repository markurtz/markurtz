// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Stack, thumbUrl } from "../api.ts";
import { useHoldKeys } from "../shell/keys.ts";

/** The keyboard shortcuts, as the help shows them. */
export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ["⌥1–5", "Gallery, single, table, map, timeline"],
  ["← → ↑ ↓", "Move between pictures, with Shift pick as you go"],
  ["Space", "Open the picture on its own, or go back"],
  ["Enter", "Open the picture on its own"],
  ["Page Up / Page Down", "The picture before or after, even while typing"],
  ["⌘A", "Pick every picture shown"],
  ["1–9", "Quick tags: add or take off the pinned tag"],
  ["B", "Paint tags on pictures"],
  ["T, P, K", "Tag, place or time the picked pictures"],
  ["[ and ]", "Fold the album, or the details"],
  ["/", "Search"],
  ["?", "These shortcuts"],
  ["Esc", "Close, or clear the selection"],
];

/** A dialog over the app, closed with Esc or a click outside. */
export const Dialog = (props: {
  readonly label: string;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => {
  const box = useRef<HTMLDialogElement>(null);
  useHoldKeys();
  useEffect(() => {
    box.current?.showModal();
  }, []);
  return (
    <dialog ref={box} aria-label={props.label} className={props.className} onClose={props.onClose}>
      {props.children}
    </dialog>
  );
};

export const Preview = ({
  stack,
  onClose,
}: {
  readonly stack: Stack;
  readonly onClose: () => void;
}) => (
  <Dialog label="Preview" className="preview" onClose={onClose}>
    <img src={thumbUrl(stack.id, "preview")} alt={stack.facts.alt ?? ""} />
    <p>{stack.files[0]?.name}</p>
  </Dialog>
);

export const Help = ({ onClose }: { readonly onClose: () => void }) => (
  <Dialog label="Keyboard shortcuts" className="help" onClose={onClose}>
    <h2>Keyboard shortcuts</h2>
    <dl>
      {SHORTCUTS.map(([key, what]) => (
        <div key={key}>
          <dt>
            <kbd>{key}</kbd>
          </dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  </Dialog>
);

/** A panel that slides in from the right, over the app: closed with Esc, a click outside or ×. */
export const Drawer = (props: {
  readonly label: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => (
  <Dialog label={props.label} className="drawer" onClose={props.onClose}>
    <header>
      <h2>{props.label}</h2>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        aria-label="Close"
        onClick={props.onClose}
      >
        ×
      </button>
    </header>
    {props.children}
  </Dialog>
);

/** A short note at the foot of the app, with an action it may offer. */
export interface Toast {
  readonly id: number;
  readonly text: string;
  /** More, in smaller type. */
  readonly more?: string;
  readonly tone?: "done" | "problem";
  readonly action?: { readonly label: string; readonly run: () => void };
}

/** How long a toast stays, in ms. */
export const TOAST_MS = 8000;

/** The app's toasts: the list, and how to add and take one away. Each goes by itself in time. */
export const useToasts = () => {
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number): void => {
    setToasts((all) => all.filter((t) => t.id !== id));
  }, []);
  const push = useCallback(
    (toast: Omit<Toast, "id">): void => {
      next.current += 1;
      const id = next.current;
      setToasts((all) => [...all.slice(-2), { ...toast, id }]);
      setTimeout(() => dismiss(id), TOAST_MS);
    },
    [dismiss],
  );
  return { toasts, push, dismiss };
};

/** The toasts, read out as they come. */
export const Toasts = (props: {
  readonly toasts: readonly Toast[];
  readonly onDismiss: (id: number) => void;
}) => (
  <ol className="toasts" aria-live="polite">
    {props.toasts.map(({ action, ...t }) => (
      <li key={t.id} className={`toast ${t.tone ?? "done"}`}>
        <span>
          {t.text}
          {t.more && <small>{t.more}</small>}
        </span>
        {action && (
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              action.run();
              props.onDismiss(t.id);
            }}
          >
            {action.label}
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-label="Dismiss"
          onClick={() => props.onDismiss(t.id)}
        >
          ×
        </button>
      </li>
    ))}
  </ol>
);

/** Something not there yet: what, and what to do about it. */
export const Empty = (props: { readonly title: string; readonly children?: ReactNode }) => (
  <div className="empty-state">
    <p className="empty-title">{props.title}</p>
    {props.children && <p className="muted">{props.children}</p>}
  </div>
);

/** Grey tiles while a folder is read. */
export const Skeleton = () => (
  <div className="skeleton" aria-busy="true" aria-label="Reading the folder">
    {Array.from({ length: 12 }, (_, i) => (
      <span key={i} />
    ))}
  </div>
);
