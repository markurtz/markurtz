// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A small form opened from a cell or a chip (the place picker, the time fields, the tag picker,
 * a tag's menu): drawn in the top layer beside what opened it, so no row, table or panel edge cuts
 * it. It takes the focus as it opens, and closes on Escape (the focus back where it came from) or
 * on a press outside it.
 *
 * @module
 */

import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { hintAt } from "../kit/parts.tsx";

/** Whether the browser draws popovers in the top layer; elsewhere (a test's page) one sits in the page. */
const TOP = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

/** The least room kept between a form and the window's edge or the panel's foot. */
const EDGE = 8;

/** A form in the top layer, beside its anchor. */
export const Popover = ({
  anchor,
  label,
  onClose,
  className,
  children,
}: {
  /** What opened it: it sits under it, or over it where there's no room below. */
  readonly anchor: RefObject<HTMLElement | null>;
  readonly label: string;
  /** Closes it; `back` when the focus goes back to the anchor (Escape), not on a press outside. */
  readonly onClose: (back: boolean) => void;
  readonly className?: string;
  /** What it holds; given as a function, `done` closes it and puts the focus back on the anchor. */
  readonly children: ReactNode | ((done: () => void) => ReactNode);
}) => {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useLayoutEffect(() => {
    const el = box.current;
    const at = anchor.current;
    /* v8 ignore next -- a guard: both are drawn before this runs */
    if (!el || !at) return undefined;
    /* v8 ignore start -- only a browser that draws popovers in the top layer places one */
    // Shown once: an effect run twice over (a strict mount) would throw on the second show.
    if (TOP && !el.matches(":popover-open")) el.showPopover();
    const place = (): void => {
      if (!TOP) return;
      // The panel's foot is the floor: a form from a low row opens over its anchor, and one too
      // tall for either side stays whole above the foot.
      const foot = (el.getRootNode() as ParentNode).querySelector(".foot");
      const floor = foot ? foot.getBoundingClientRect().top : window.innerHeight;
      const size = el.getBoundingClientRect();
      const p = hintAt(at.getBoundingClientRect(), size, {
        width: window.innerWidth,
        height: floor,
      });
      // No taller than the room above the foot: a tall form (a place's map) scrolls inside itself.
      el.style.setProperty("--pw-pop-max", `${Math.max(0, floor - 2 * EDGE)}px`);
      el.style.top = `${Math.max(EDGE, Math.min(p.top, floor - EDGE - size.height))}px`;
      el.style.left = `${p.left}px`;
    };
    // It is placed again as it grows (a list of tags found, a place's map).
    const grown = TOP && typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    grown?.observe(el);
    /* v8 ignore stop */
    place();
    // The box it opens to be typed in, where it marks one; else its first control.
    (
      el.querySelector<HTMLElement>("[data-first]") ??
      el.querySelector<HTMLElement>("input, select, textarea, button")
    )?.focus();
    // A scroll inside the panel stays inside its shadow root, so it is heard there as well as on
    // the window: the form follows its anchor whichever of the two scrolls.
    const root = el.getRootNode();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    root.addEventListener("scroll", place, true);
    return () => {
      /* v8 ignore start -- only where the browser draws popovers */
      grown?.disconnect();
      if (TOP && el.isConnected && el.matches(":popover-open")) el.hidePopover();
      /* v8 ignore stop */
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      root.removeEventListener("scroll", place, true);
    };
  }, [anchor]);
  useEffect(() => {
    const el = box.current;
    /* v8 ignore next -- a guard: drawn before this runs */
    if (!el) return undefined;
    const away = (e: Event): void => {
      const path = e.composedPath();
      if (!path.includes(el) && !path.includes(anchor.current as EventTarget)) close.current(false);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close.current(true);
      anchor.current?.focus({ preventScroll: true });
    };
    // Tab out of it closes it: the focus never sits behind a form still open. A move into
    // another form (one it opened) or back to its anchor leaves it be.
    const left = (e: FocusEvent): void => {
      const to = e.relatedTarget as Element | null;
      if (!to || el.contains(to) || to === anchor.current || to.closest(".pw-popover")) return;
      close.current(false);
    };
    document.addEventListener("pointerdown", away, true);
    el.addEventListener("keydown", key);
    el.addEventListener("focusout", left);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      el.removeEventListener("keydown", key);
      el.removeEventListener("focusout", left);
    };
  }, [anchor]);
  const done = (): void => {
    const at = anchor.current;
    // Where the focus goes when the change takes the anchor away (a chip removed or renamed):
    // its cell's add button, else its row.
    const near =
      at?.closest(".pw-tags")?.querySelector<HTMLElement>(".pw-tag-add") ??
      at?.closest<HTMLElement>("[data-row]");
    onClose(true);
    at?.focus({ preventScroll: true });
    // Looked at once the change is drawn. The form itself is gone by then (closing it is what
    // `done` does), so the look can't be tied to its life: it reads only what is still drawn.
    setTimeout(() => {
      if (at && !at.isConnected && near?.isConnected) near.focus({ preventScroll: true });
    });
  };
  return (
    <div
      ref={box}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a dialog element's own open state fights the top layer it is shown in
      role="dialog"
      popover={TOP ? "manual" : undefined}
      aria-label={label}
      className={className ? `pw-popover ${className}` : "pw-popover"}
    >
      {typeof children === "function" ? children(done) : children}
    </div>
  );
};
