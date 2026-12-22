// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A pop-over: a box under the button that opened it, drawn over the whole window so no column
 * clips it, kept inside the window, and above the button when there is more room there. One is
 * open at a time, or one inside another; Esc, a click outside or the button again closes it, and
 * focus goes back to the button. It follows its button as anything around the button scrolls, and
 * closes once the button scrolls out of sight.
 *
 * @module
 */

import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useHoldKeys } from "../shell/keys.ts";
import { LayerParent, useDismiss, useLayerRoot } from "./layer.ts";

/** The space kept between a pop-over and the window's edge, or its button, in pixels. */
const GAP = 6;

/** Where a pop-over goes, as fixed-position style. */
export type Placement = Pick<CSSProperties, "left" | "top" | "bottom" | "maxHeight">;

/**
 * Where a pop-over of this width goes beside a button: under it, or above it when the room
 * under it is short and the room above is more; its start lined up with the button's (or its end,
 * with `align` end), and moved in to stay inside the window.
 */
export const placeBy = (
  button: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  width: number,
  view: { readonly width: number; readonly height: number },
  align: "start" | "end" = "start",
): Placement => {
  const wanted = align === "start" ? button.left : button.right - width;
  const left = Math.max(GAP, Math.min(wanted, view.width - width - GAP));
  const below = view.height - button.bottom - 2 * GAP;
  const above = button.top - 2 * GAP;
  return below >= 320 || below >= above
    ? { left, top: button.bottom + GAP, maxHeight: below }
    : { left, bottom: view.height - button.top + GAP, maxHeight: above };
};

/** A pop-over beside the element `anchor` names, while it is shown. */
export const Popover = (props: {
  readonly anchor: RefObject<HTMLElement | null>;
  readonly label: string;
  readonly onClose: () => void;
  /** Its width in pixels; 320 unless set. */
  readonly width?: number;
  readonly align?: "start" | "end";
  readonly role?: "dialog" | "menu";
  readonly className?: string;
  readonly children?: ReactNode;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const width = props.width ?? 320;
  const [at, setAt] = useState<Placement>({});
  const root = useLayerRoot();
  useHoldKeys();
  const layer = useDismiss(props.onClose, [box, props.anchor]);
  const close = useEffectEvent(() => props.onClose());
  useLayoutEffect(() => {
    // It opens from its button, so the button is there.
    const anchor = props.anchor.current as HTMLElement;
    const own = box.current;
    const place = (): void => {
      setAt(
        placeBy(
          anchor.getBoundingClientRect(),
          width,
          { width: globalThis.innerWidth, height: globalThis.innerHeight },
          props.align,
        ),
      );
    };
    place();
    // The first field, else the first button, takes the keys; closing gives them back.
    own
      ?.querySelector<HTMLElement>("input, [role=menuitem], [role=menuitemcheckbox], button")
      ?.focus();
    /** A scroll around the button moves the pop-over with it, or closes it once it is out of sight. */
    const scrolled = (e: Event): void => {
      const by = e.target;
      if (by instanceof Node && own?.contains(by)) return;
      if (by instanceof Element && by.contains(anchor)) {
        const a = anchor.getBoundingClientRect();
        const view = by.getBoundingClientRect();
        if (a.bottom <= view.top || a.top >= view.bottom) {
          close();
          return;
        }
      }
      place();
    };
    globalThis.addEventListener("resize", place);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      globalThis.removeEventListener("resize", place);
      document.removeEventListener("scroll", scrolled, true);
      // Focus goes back to the button unless it already went elsewhere, as a click outside sends it.
      const active = document.activeElement;
      if (!active || active === document.body || own?.contains(active)) anchor.focus();
    };
  }, [props.anchor, props.align, width]);
  return createPortal(
    <div
      ref={box}
      role={props.role ?? "dialog"}
      aria-label={props.label}
      className={props.className ? `popover ${props.className}` : "popover"}
      style={{ ...at, width }}
    >
      <LayerParent value={layer}>{props.children}</LayerParent>
    </div>,
    root,
  );
};

/**
 * A button that opens and closes a pop-over, and the pop-over's state: `open`, and `close` to
 * close it from inside.
 */
export const usePopover = () => {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return {
    anchor,
    open,
    close: () => setOpen(false),
    /** What the button that opens it takes. */
    button: {
      ref: anchor,
      "aria-expanded": open,
      onClick: () => setOpen((o) => !o),
    },
  };
};
