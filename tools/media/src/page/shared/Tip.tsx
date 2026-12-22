// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Hover tips: a small dark label over an element, shown a moment after the pointer rests on it or
 * at once when the keyboard reaches it. Every icon button has one, and so does every name cut
 * short, which shows its full text.
 *
 * @module
 */

import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLayerRoot } from "./layer.ts";

/** How long the pointer rests before a tip shows, in ms. */
export const TIP_MS = 400;

/** Where a tip goes: over its element, centered, kept inside the window; under it at the top. */
export const tipAt = (
  box: Pick<DOMRect, "left" | "width" | "top" | "bottom">,
  viewWidth: number,
): CSSProperties => {
  const center = Math.max(8, Math.min(box.left + box.width / 2, viewWidth - 8));
  return box.top > 40
    ? { left: center, bottom: globalThis.innerHeight - box.top + 6 }
    : { left: center, top: box.bottom + 6 };
};

/** The least room kept between a tip and the window's side, in pixels. */
const EDGE = 8;

/**
 * How far a tip drawn here must move sideways to stay inside the window: left when it runs past
 * the right side, right when past the left; none when it fits.
 */
export const nudgeOf = (tip: Pick<DOMRect, "left" | "right">, viewWidth: number): number => {
  if (tip.right > viewWidth - EDGE) return viewWidth - EDGE - tip.right;
  if (tip.left < EDGE) return EDGE - tip.left;
  return 0;
};

/**
 * A tip for one element: the props it takes (spread them on it) and the tip to render beside it.
 *
 * @param text What the tip says; none shows no tip.
 * @param when Whether it should show now, asked as it is about to: a name shows its tip only when
 *   cut short.
 */
export const useTip = <T extends HTMLElement>(
  text: string | undefined,
  when: (el: T) => boolean = () => true,
) => {
  const id = useId();
  const root = useLayerRoot();
  const ref = useRef<T>(null);
  const [at, setAt] = useState<CSSProperties>();
  const box = useRef<HTMLSpanElement>(null);
  // Drawn at its full width first, centered on its element; then moved in if it runs out.
  useLayoutEffect(() => {
    const tip = box.current;
    if (!tip || typeof at?.left !== "number") return;
    const by = nudgeOf(tip.getBoundingClientRect(), globalThis.innerWidth);
    if (by) tip.style.left = `${at.left + by}px`;
  }, [at]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (): void => {
    const el = ref.current;
    if (!text || !el || !when(el)) return;
    setAt(tipAt(el.getBoundingClientRect(), globalThis.innerWidth));
  };
  const hide = (): void => {
    clearTimeout(timer.current);
    setAt(undefined);
  };
  return {
    show,
    hide,
    props: {
      ref,
      onPointerEnter: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(show, TIP_MS);
      },
      onPointerLeave: hide,
      // Only when the keys moved there: a pop-over a click opened focuses its first field quietly.
      onFocus: (e: FocusEvent<T>) => {
        if (e.target.matches(":focus-visible")) show();
      },
      onBlur: hide,
      ...(at ? { "aria-describedby": id } : {}),
    },
    tip:
      at &&
      createPortal(
        <span ref={box} id={id} role="tooltip" className="tip" style={at}>
          {text}
        </span>,
        root,
      ),
  };
};

/** Whether an element's text is cut short. */
export const cutShort = (el: HTMLElement): boolean => el.scrollWidth > el.clientWidth;

/** What takes the keys for a name inside it: a button, link, label or menu item. */
const FOCUS_HOST = "button, summary, a[href], label, [role^=menuitem], [role=option], [tabindex]";

/**
 * A name on one line: cut short with an ellipsis, its full text in a tip when it is. The tip shows
 * when the keyboard reaches what holds the name, or, with nothing around it to take the keys, the
 * name itself, which takes them while it is cut short.
 */
export const Truncate = (props: { readonly text: string; readonly className?: string }) => {
  const { props: tip, tip: shown, show, hide } = useTip<HTMLSpanElement>(props.text, cutShort);
  const el = tip.ref;
  const [reachable, setReachable] = useState(false);
  const onShow = useEffectEvent(show);
  const onHide = useEffectEvent(hide);
  useEffect(() => {
    // Drawn, so there.
    const name = el.current as HTMLSpanElement;
    const host = name.parentElement?.closest<HTMLElement>(FOCUS_HOST);
    if (host) {
      const focus = (): void => onShow();
      const blur = (): void => onHide();
      host.addEventListener("focusin", focus);
      host.addEventListener("focusout", blur);
      return () => {
        host.removeEventListener("focusin", focus);
        host.removeEventListener("focusout", blur);
      };
    }
    const reach = (): void => setReachable(cutShort(name));
    reach();
    globalThis.addEventListener("resize", reach);
    return () => globalThis.removeEventListener("resize", reach);
  }, [el]);
  return (
    <>
      <span
        {...tip}
        {...(reachable ? { tabIndex: 0 } : {})}
        className={props.className ? `truncate ${props.className}` : "truncate"}
      >
        {props.text}
      </span>
      {shown}
    </>
  );
};

/** Two handlers as one: the caller's, then the tip's. */
const both =
  <E,>(a: ((e: E) => void) | undefined, b: (e: E) => void) =>
  (e: E): void => {
    a?.(e);
    b(e);
  };

/** A button that shows an icon: its name is read out and shown in a tip. */
export const IconButton = ({
  label,
  children,
  className,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "type"> & {
  readonly label: string;
  readonly children?: ReactNode;
}) => {
  const { props: tip, tip: shown } = useTip<HTMLButtonElement>(label);
  return (
    <>
      <button
        type="button"
        className={className ?? "btn btn--ghost btn--sm btn--icon"}
        aria-label={label}
        {...rest}
        {...tip}
        onPointerEnter={both(onPointerEnter, tip.onPointerEnter)}
        onPointerLeave={both(onPointerLeave, tip.onPointerLeave)}
        onFocus={both(onFocus, tip.onFocus)}
        onBlur={both(onBlur, tip.onBlur)}
      >
        {children}
      </button>
      {shown}
    </>
  );
};
