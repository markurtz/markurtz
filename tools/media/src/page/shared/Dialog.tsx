// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Boxes over the window: a dialog in the middle, and a side panel that slides in from the right.
 * Either closes any pop-over as it opens, holds the window's keys while open, and closes with Esc,
 * a click outside it, or its own ×.
 *
 * @module
 */

import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";
import { useHoldKeys } from "../shell/keys.ts";
import { closeLayers } from "./layer.ts";
import { IconButton } from "./Tip.tsx";

/** A dialog over the window, closed with Esc or a click outside. */
export const Dialog = (props: {
  readonly label: string;
  readonly className: string;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) => {
  const box = useRef<HTMLDialogElement>(null);
  useHoldKeys();
  useEffect(() => {
    closeLayers();
    box.current?.showModal();
  }, []);
  /** A click on the backdrop lands on the dialog itself, outside its box. */
  const outside = (e: MouseEvent<HTMLDialogElement>): void => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const inside =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inside) props.onClose();
  };
  return (
    // The dialog's own keys (Esc) close it; a click here is only one on its backdrop.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={box}
      aria-label={props.label}
      className={props.className}
      onClose={props.onClose}
      onClick={outside}
    >
      {props.children}
    </dialog>
  );
};

/** A panel that slides in from the right, with its name and × at its head. */
export const SidePanel = (props: {
  readonly label: string;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) => (
  <Dialog label={props.label} className="side-panel" onClose={props.onClose}>
    <header>
      <h2>{props.label}</h2>
      <IconButton label="Close" onClick={props.onClose}>
        ×
      </IconButton>
    </header>
    <div className="side-panel-body">{props.children}</div>
  </Dialog>
);
