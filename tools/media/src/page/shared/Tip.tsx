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
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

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
  const ref = useRef<T>(null);
  const [at, setAt] = useState<CSSProperties>();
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
    props: {
      ref,
      onPointerEnter: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(show, TIP_MS);
      },
      onPointerLeave: hide,
      onFocus: show,
      onBlur: hide,
      ...(at ? { "aria-describedby": id } : {}),
    },
    tip:
      at &&
      createPortal(
        <span id={id} role="tooltip" className="tip" style={at}>
          {text}
        </span>,
        document.body,
      ),
  };
};

/** Whether an element's text is cut short. */
export const cutShort = (el: HTMLElement): boolean => el.scrollWidth > el.clientWidth;

/** A name on one line: cut short with an ellipsis, its full text in a tip when it is. */
export const Truncate = (props: { readonly text: string; readonly className?: string }) => {
  const { props: tip, tip: shown } = useTip<HTMLSpanElement>(props.text, cutShort);
  return (
    <>
      <span {...tip} className={props.className ? `truncate ${props.className}` : "truncate"}>
        {props.text}
      </span>
      {shown}
    </>
  );
};

/** A button that shows an icon: its name is read out and shown in a tip. */
export const IconButton = ({
  label,
  children,
  className,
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
      >
        {children}
      </button>
      {shown}
    </>
  );
};
