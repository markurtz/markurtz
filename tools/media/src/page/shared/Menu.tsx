// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A menu: a button that opens a short list of actions, each named for its result with one help
 * line under it. The arrow keys, Home and End move between them; Enter or a click runs one and
 * closes the menu.
 *
 * @module
 */

import { type KeyboardEvent, type ReactNode, useId } from "react";
import { Popover, usePopover } from "./Popover.tsx";

/** One action in a menu. */
export interface MenuItem {
  readonly label: string;
  /** One line under the name saying more; the name never relies on it. */
  readonly help?: string;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
  /** Set for a choice that is on or off, such as a sort: whether it is the one picked. */
  readonly checked?: boolean;
  /** An action that can't be taken back, drawn in red. */
  readonly danger?: boolean;
}

/** A line between groups of items. */
export const DIVIDER = "-";

/** Moves focus among the items of the menu an item is in, with the arrow keys, Home and End. */
export const moveInMenu = (e: KeyboardEvent<HTMLElement>): void => {
  const menu = e.currentTarget.closest("[role=menu]") as HTMLElement;
  const items = [
    ...menu.querySelectorAll<HTMLElement>(
      "[role=menuitem]:not(:disabled), [role=menuitemradio]:not(:disabled)",
    ),
  ];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to =
    e.key === "ArrowDown"
      ? (at + 1) % items.length
      : e.key === "ArrowUp"
        ? (at - 1 + items.length) % items.length
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : undefined;
  if (to === undefined) return;
  e.preventDefault();
  items[to]?.focus();
};

/** An item's label, to key the divider after it by. */
const labelOf = (item: MenuItem | typeof DIVIDER | undefined): string =>
  item === undefined || item === DIVIDER ? "" : item.label;

/** One item, named by its label alone, with its help line read as its description. */
const Item = (props: { readonly item: MenuItem; readonly onDone: () => void }) => {
  const id = useId();
  const { item } = props;
  return (
    <button
      type="button"
      role={item.checked === undefined ? "menuitem" : "menuitemradio"}
      {...(item.checked === undefined ? {} : { "aria-checked": item.checked })}
      className={item.danger ? "menu-item danger" : "menu-item"}
      disabled={item.disabled}
      aria-labelledby={`${id}-label`}
      {...(item.help ? { "aria-describedby": `${id}-help` } : {})}
      onKeyDown={moveInMenu}
      onClick={() => {
        props.onDone();
        item.onSelect();
      }}
    >
      <span id={`${id}-label`} className="menu-label truncate">
        {item.label}
      </span>
      {item.help && (
        <small id={`${id}-help`} className="menu-help">
          {item.help}
        </small>
      )}
    </button>
  );
};

/**
 * A key for each entry: its label, or the label before a divider, with a count added when the
 * same one came before.
 */
export const keysOf = (items: readonly (MenuItem | typeof DIVIDER)[]): string[] => {
  const seen = new Map<string, number>();
  return items.map((item, i) => {
    const base = item === DIVIDER ? `after-${labelOf(items[i - 1])}` : item.label;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base}#${n}` : base;
  });
};

/** A button and its menu of actions. */
export const MenuButton = (props: {
  /** What the button shows. */
  readonly children?: ReactNode;
  /** The menu's name, read out and on the button when it shows only an icon. */
  readonly label: string;
  readonly items: readonly (MenuItem | typeof DIVIDER)[];
  readonly className?: string;
  readonly align?: "start" | "end";
  readonly width?: number;
}) => {
  const menu = usePopover();
  const keys = keysOf(props.items);
  return (
    <>
      <button
        type="button"
        className={props.className ?? "btn btn--ghost btn--sm"}
        aria-haspopup="menu"
        {...menu.button}
        {...(typeof props.children === "string" ? {} : { "aria-label": props.label })}
      >
        {props.children}
      </button>
      {menu.open && (
        <Popover
          anchor={menu.anchor}
          label={props.label}
          role="menu"
          className="menu"
          width={props.width ?? 280}
          {...(props.align ? { align: props.align } : {})}
          onClose={menu.close}
        >
          <div className="menu-items">
            {props.items.map((item, i) =>
              item === DIVIDER ? (
                <hr key={keys[i]} className="menu-divider" />
              ) : (
                <Item key={keys[i]} item={item} onDone={menu.close} />
              ),
            )}
          </div>
        </Popover>
      )}
    </>
  );
};
