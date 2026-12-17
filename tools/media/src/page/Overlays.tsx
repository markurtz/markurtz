// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { type ReactNode, useEffect, useRef } from "react";
import { type Stack, thumbUrl } from "./api.ts";

/** The keyboard shortcuts, as the help shows them. */
export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ["Arrows", "Move; with Shift, select as you go"],
  ["Space", "Preview"],
  ["T", "Tags"],
  ["P", "Place"],
  ["K", "Time"],
  ["A", "Words and alt text"],
  ["⌘A", "Select the day"],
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
