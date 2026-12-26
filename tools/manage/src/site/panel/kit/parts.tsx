// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The parts every screen is built from, so the panel reads as one quiet system:
 *
 * - {@link Group}: a small label over a run of rows or cards, with an action on its right.
 * - {@link Row}: an icon, a label, a one-line preview (words or thumbnails) and a chevron.
 * - {@link Card}: a body section: its title, a count, a menu (or a tack with why), its rows.
 * - {@link Fill}: a value, and how it was filled: from the file or typed, filled for you, a best
 *   guess to accept, or needed with nothing to guess from.
 * - {@link Tick}, {@link Where}, {@link Sync}: a picture's state, one icon each, words on hover.
 * - {@link Seg}, {@link Chip}, {@link Thumbs}, {@link Tip}, {@link BackTo}.
 *
 * Help is a hover on an icon, never a sentence on the screen; words are short and plain.
 *
 * @module
 */

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons.tsx";
import { KIT_WORDS } from "./words.ts";

/** A small label over a run of rows or cards, with an action on its right. */
export const Group = ({
  label,
  action,
  children,
}: {
  readonly label: string;
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}) => {
  const id = useId();
  return (
    <section className="k-group" aria-labelledby={id}>
      <div className="k-label">
        <h3 id={id}>{label}</h3>
        {action}
      </div>
      {children}
    </section>
  );
};

/** A quiet action in a label or under a run: an icon and a few words. */
export const Add = ({
  label,
  onClick,
  icon = "plus",
  disabled,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly icon?: IconName;
  readonly disabled?: boolean;
}) => (
  <button type="button" className="k-add" onClick={onClick} disabled={disabled}>
    <Icon name={icon} />
    <span>{label}</span>
  </button>
);

/**
 * A row that opens what it holds: an icon, a label, a one-line preview, marks, and a chevron. A
 * link goes to another page of the site; a button opens a screen of the panel.
 */
export const Row = ({
  icon,
  label,
  preview,
  marks,
  onOpen,
  href,
  sub,
  current,
  title,
  failed,
}: {
  /** A check fails on what it holds: marked amber. */
  readonly failed?: boolean;
  readonly icon: IconName;
  readonly label: string;
  /** What it holds, in a line: words, or thumbnails. */
  readonly preview?: ReactNode;
  /** Small marks after the preview: a pin, a state icon, a count. */
  readonly marks?: ReactNode;
  readonly onOpen?: () => void;
  readonly href?: string;
  /** A row inside a card: a little tighter. */
  readonly sub?: boolean;
  /** The row just stepped back from, which takes the focus again. */
  readonly current?: boolean;
  /** What a hover says, when the label alone doesn't. */
  readonly title?: string;
}) => {
  const ref = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    if (current) ref.current?.focus({ preventScroll: false });
  }, [current]);
  const inner = (
    <>
      <Icon name={icon} />
      <span className="k-row-label">{label}</span>
      <span className="k-row-preview">{preview}</span>
      {marks ? <span className="k-row-marks">{marks}</span> : null}
      <Icon name={href ? "external" : "right"} />
    </>
  );
  const cls = sub ? "k-row sub" : "k-row";
  return href ? (
    <a className={cls} href={href} ref={ref} title={title}>
      {inner}
    </a>
  ) : (
    <button
      type="button"
      className={cls}
      onClick={onOpen}
      ref={ref}
      title={title}
      {...(failed && { "data-failed": "" })}
    >
      {inner}
    </button>
  );
};

/** One action of a card's menu. */
export interface MenuItem {
  readonly label: string;
  readonly icon?: IconName;
  readonly onPick: () => void;
  readonly disabled?: boolean;
  /** An action that takes something away, drawn in red. */
  readonly danger?: boolean;
}

/**
 * A small menu button (WAI-ARIA): opens on click, Enter, Space or ↓; the arrows, Home and End move
 * between items; Escape or Tab closes it, and Escape gives the focus back to the button.
 */
export const Menu = ({
  label,
  items,
  icon = "dots",
}: {
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly icon?: IconName;
}) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  // Which end the focus goes to as it opens: the last item when opened with the up arrow.
  const from = useRef<"first" | "last">("first");
  useLayoutEffect(() => {
    if (!open) return;
    const all = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
    ];
    // With nothing to pick, the list itself takes the focus, so Escape still closes it.
    (all.at(from.current === "last" ? -1 : 0) ?? list.current)?.focus();
    from.current = "first";
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: Event): void => {
      const path = e.composedPath();
      if (
        !path.includes(list.current as EventTarget) &&
        !path.includes(button.current as EventTarget)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const close = (focus: boolean): void => {
    setOpen(false);
    if (focus) button.current?.focus({ preventScroll: true });
  };
  return (
    <span className="k-menu">
      <button
        type="button"
        className="k-icon-button"
        ref={button}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        // The list is in the page only while it is open.
        aria-controls={open ? id : undefined}
        id={`${id}-button`}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          from.current = e.key === "ArrowUp" ? "last" : "first";
          setOpen(true);
        }}
      >
        <Icon name={icon} />
      </button>
      {open ? (
        <ul
          className="k-menu-list"
          role="menu"
          id={id}
          aria-labelledby={`${id}-button`}
          tabIndex={-1}
          ref={list}
          onKeyDown={(e) => {
            const all = [
              ...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
            ];
            const at = all.indexOf(e.target as HTMLButtonElement);
            const to: Record<string, number> = {
              ArrowDown: (at + 1) % all.length,
              ArrowUp: (at - 1 + all.length) % all.length,
              Home: 0,
              End: all.length - 1,
            };
            if (e.key in to) all[to[e.key] as number]?.focus();
            else if (e.key === "Escape") close(true);
            else if (e.key === "Tab") close(false);
            else return;
            if (e.key !== "Tab") e.preventDefault();
            e.stopPropagation();
          }}
        >
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={item.disabled}
                data-danger={item.danger || undefined}
                onClick={() => {
                  close(true);
                  item.onPick();
                }}
              >
                {item.icon ? <Icon name={item.icon} /> : null}
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
};

/** How long a hint's words stay once the pointer has left them, in ms: time to cross to them. */
export const HINT_LINGER_MS = 150;

/** The gap between a hint's icon and its words, and the least room kept from the window's edge. */
const HINT_GAP = 4;
const HINT_EDGE = 8;

/**
 * Where a hint's words go for its icon: under it, right edges in line, or over it when the window has
 * no room below; never past the window's edge. Fixed to the window, as the words draw in the top
 * layer, over any row, card or panel edge that would cut them.
 */
export const hintAt = (
  icon: Pick<DOMRect, "top" | "bottom" | "left" | "right">,
  words: Pick<DOMRect, "width" | "height">,
  view: { readonly width: number; readonly height: number },
): { readonly top: number; readonly left: number } => {
  const below = icon.bottom + HINT_GAP;
  const top =
    below + words.height <= view.height - HINT_EDGE ||
    icon.top - HINT_GAP - words.height < HINT_EDGE
      ? below
      : icon.top - HINT_GAP - words.height;
  const left = Math.min(
    Math.max(HINT_EDGE, icon.right - words.width),
    view.width - HINT_EDGE - words.width,
  );
  return { top: Math.round(top), left: Math.round(Math.max(HINT_EDGE, left)) };
};

/**
 * What a hover says, made for every hand: a small button around an icon that shows its words on
 * hover, on focus (the keyboard) and on a tap (touch), and hides them again on Escape or on
 * leaving. A screen reader reads the words as the button's name. The words draw in the top layer
 * (a popover), so a row's, a table's or the panel's edge never cuts them.
 */
export const Hint = ({
  text,
  className,
  children,
}: {
  readonly text: string;
  readonly className?: string;
  readonly children: ReactNode;
}) => {
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = words.current;
    const at = button.current;
    // Where popovers draw in the top layer; elsewhere (an old browser, a test's page) the words
    // stay under the icon. A hidden hint has no words to place.
    if (!el || !at || typeof el.showPopover !== "function") return undefined;
    // Taken out of the page as it hides, the words leave the top layer with it; an effect run
    // twice over (as React does while developing) finds them closed again in between.
    if (!el.matches(":popover-open")) el.showPopover();
    const place = (): void => {
      const { top, left } = hintAt(at.getBoundingClientRect(), el.getBoundingClientRect(), {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      el.style.top = `${top}px`;
      el.style.left = `${left}px`;
    };
    place();
    // A scroll or a resize moves the icon: the words go with it.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      if (el.matches(":popover-open")) el.hidePopover();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the words render only when shown
  }, [shown]);
  // Escape hides the words however they came to show (the pointer over them too), and goes no
  // further: the panel's Escape (a step back) waits for the next press.
  useEffect(() => {
    if (!shown) return undefined;
    const escape = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setShown(false);
    };
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [shown]);
  // The pointer may cross from the icon to the words and stay on them: they go a moment after it
  // has left both.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const over = (): void => {
    clearTimeout(leaving.current);
    setShown(true);
  };
  const left = (): void => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => setShown(false), HINT_LINGER_MS);
  };
  // Whether the words showed as the press began: a tap shows them, the next one hides them.
  const pressedShown = useRef<boolean>(undefined);
  return (
    <span
      className={className ? `k-hint ${className}` : "k-hint"}
      onMouseEnter={over}
      onMouseLeave={left}
    >
      <button
        type="button"
        className="k-hint-button"
        ref={button}
        aria-label={text}
        onPointerDown={() => {
          pressedShown.current = shown;
        }}
        onFocus={over}
        onBlur={() => {
          clearTimeout(leaving.current);
          setShown(false);
        }}
        onClick={() => {
          clearTimeout(leaving.current);
          setShown(!(pressedShown.current ?? shown));
          pressedShown.current = undefined;
        }}
      >
        {children}
      </button>
      {shown ? (
        <span className="k-tooltip" aria-hidden="true" popover="manual" ref={words}>
          {text}
        </span>
      ) : null}
    </span>
  );
};

/** A lock on a part every page of its type has: hovering it says why. */
export const Lock = ({ why }: { readonly why: string }) => (
  <Hint text={why} className="k-lock">
    <Icon name="lock" />
  </Hint>
);

/** A part the page always has, where it is: a tack, not a lock, since it opens and edits. */
export const Pinned = ({ why }: { readonly why: string }) => (
  <Hint text={why} className="k-lock">
    <Icon name="tack" />
  </Hint>
);

/**
 * A section of the body: its title, what it holds (a count), and its menu (rename, move up or down,
 * remove), or a tack with why for a part the page type always has. A closing card (Everything
 * else) is drawn quieter.
 */
export const Card = ({
  title,
  icon,
  meta,
  locked,
  menu,
  rest,
  onOpen,
  current,
  failed,
  children,
}: {
  readonly title: string;
  /** A check fails on the card's own part: its title is marked amber. */
  readonly failed?: boolean;
  /** Opens the card's own screen, from its title. */
  readonly onOpen?: () => void;
  /** The card just stepped back from, whose title takes the focus again. */
  readonly current?: boolean;
  readonly icon?: IconName;
  readonly meta?: ReactNode;
  /** Why it can't be taken away or moved, for a part the page type always has. */
  readonly locked?: string;
  readonly menu?: readonly MenuItem[];
  readonly rest?: boolean;
  readonly children?: ReactNode;
}) => (
  <article className={rest ? "k-card rest" : "k-card"} aria-label={title}>
    <header className="k-card-head">
      {icon ? <Icon name={icon} /> : null}
      <h4>
        {onOpen ? (
          <CardOpen onOpen={onOpen} current={current} failed={failed}>
            {title}
          </CardOpen>
        ) : (
          title
        )}
      </h4>
      {meta ? <span className="k-card-meta">{meta}</span> : null}
      {locked ? (
        <Pinned why={locked} />
      ) : menu?.length ? (
        <Menu label={`${title}: more`} items={menu} />
      ) : null}
    </header>
    {children}
  </article>
);

/** A card's title as a button that opens its screen; the one stepped back from takes the focus. */
const CardOpen = ({
  onOpen,
  current,
  failed,
  children,
}: {
  readonly onOpen: () => void;
  readonly current?: boolean | undefined;
  readonly failed?: boolean | undefined;
  readonly children: ReactNode;
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (current) ref.current?.focus({ preventScroll: false });
  }, [current]);
  return (
    <button
      type="button"
      className="k-card-open"
      ref={ref}
      onClick={onOpen}
      {...(failed && { "data-failed": "" })}
    >
      {children}
    </button>
  );
};

/** The word a best guess shows beside its value, so it reads at a glance. */
export const GUESS_WORD = KIT_WORDS.guess;

/** How a value was filled. */
export type How = "file" | "typed" | "auto" | "guess" | "need";

/**
 * A value with how it was filled: plain from the file or typed; a small teal spark when it was
 * filled for you (hover says where from); a soft amber chip with the word Guess for a best guess
 * (hover gives the reasons, ✓ accepts it); a dashed red box when it's needed and nothing can guess
 * it.
 */
export const Fill = ({
  value,
  how = "file",
  why,
  onAccept,
  label,
}: {
  readonly value?: ReactNode;
  readonly how?: How;
  /** Where it came from, or why it is the best guess, or what is needed. */
  readonly why?: string;
  readonly onAccept?: () => void;
  /** What the value is, for a screen reader: "Place". */
  readonly label?: string;
}) => {
  if (how === "need")
    return (
      <Hint text={why ?? `${label ?? ""} needed`.trim()} className="k-fill need">
        <span className="vh">{`${label ?? ""} needed`.trim()}</span>
      </Hint>
    );
  return (
    <span
      className={`k-fill ${how}`}
      {...((how === "file" || how === "typed") && why ? { title: why } : {})}
    >
      {how === "auto" ? (
        <Hint text={why ?? KIT_WORDS.filled}>
          <Icon name="spark" />
        </Hint>
      ) : null}
      {how === "guess" ? (
        <Hint text={KIT_WORDS.bestGuess(why)}>
          <b className="k-guess">{GUESS_WORD}</b>
        </Hint>
      ) : null}
      <span className="k-fill-value">{value}</span>
      {how === "guess" && onAccept ? (
        <button
          type="button"
          className="k-accept"
          aria-label={KIT_WORDS.acceptOf(label)}
          title={KIT_WORDS.accept}
          onClick={onAccept}
        >
          <Icon name="check" />
        </button>
      ) : null}
    </span>
  );
};

/** A picture's tick: whether it goes on the site; hovering one left off says why. */
export const Tick = ({
  on,
  label,
  why,
  onChange,
}: {
  readonly on: boolean;
  /** Which picture, for a screen reader. */
  readonly label: string;
  /** Why it is left off, or what ticking it does. */
  readonly why?: string;
  readonly onChange?: (on: boolean) => void;
}) => (
  <label className="k-tick" title={why ?? (on ? "Goes on the site" : "Left off the site")}>
    <input
      type="checkbox"
      checked={on}
      aria-label={label}
      disabled={!onChange}
      onChange={(e) => onChange?.(e.target.checked)}
    />
    {/* The check is drawn only when ticked: a color that hides it is one high contrast overrides. */}
    <span aria-hidden="true">{on ? <Icon name="check" /> : null}</span>
  </label>
);

/** Where a picture lives. */
export type Lives = "both" | "mac" | "site";

const LIVES: Readonly<Record<Lives, readonly [IconName, string]>> = {
  both: ["both", KIT_WORDS.onBoth],
  mac: ["laptop", KIT_WORDS.onMac],
  site: ["cloud", KIT_WORDS.onSite],
};

/** Where a picture lives, as one icon: words on hover. */
export const Where = ({ at }: { readonly at: Lives }) => {
  const [icon, words] = LIVES[at];
  return (
    <Hint text={words} className="k-state where">
      <Icon name={icon} />
    </Hint>
  );
};

/** How a picture stands against the site. */
export type Syncing = "new" | "changed" | "blocked";

const SYNCS: Readonly<Record<Syncing, readonly [IconName, string]>> = {
  new: ["plus", KIT_WORDS.isNew],
  changed: ["edit", KIT_WORDS.isChanged],
  blocked: ["alert", KIT_WORDS.isBlocked],
};

/**
 * A picture's sync state, as one icon with words on hover; a blocked one also says what it needs
 * beside the icon, in red, so it reads at a glance.
 */
export const Sync = ({
  state,
  why,
  word = true,
}: {
  readonly state: Syncing;
  readonly why?: string;
  /** Whether a blocked state says why beside its icon; off where the caller says it elsewhere. */
  readonly word?: boolean;
}) => {
  const [icon, words] = SYNCS[state];
  const said = why ? `${words}: ${why}` : words;
  return (
    <Hint text={said} className={`k-state sync ${state}`}>
      <Icon name={icon} />
      {word && state === "blocked" && why ? <span className="k-state-word">{why}</span> : null}
    </Hint>
  );
};

/** A picture's state icons, after its name: where it lives, then its sync state if any. */
export const PictureState = ({
  at,
  sync,
  why,
  word = true,
}: {
  readonly at: Lives;
  readonly sync?: Syncing | undefined;
  readonly why?: string | undefined;
  /** Whether a blocked state says why beside its icon. */
  readonly word?: boolean;
}) => (
  <span className="k-states">
    <Where at={at} />
    {sync ? <Sync state={sync} word={word} {...(why ? { why } : {})} /> : null}
  </span>
);

/** A short choice as a segmented control: a radio group. */
export const Seg = <T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly {
    readonly value: T;
    readonly label: string;
    readonly icon?: IconName;
  }[];
  readonly value: T | undefined;
  readonly onChange: (value: T) => void;
}) => {
  const name = useId();
  return (
    <span className="k-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? "on" : undefined} title={o.label}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          {o.icon ? <Icon name={o.icon} /> : null}
          {o.icon && o.label ? <span className="k-seg-words">{o.label}</span> : o.label}
        </label>
      ))}
    </span>
  );
};

/** A rule or filter as a chip: an icon and its words, with a way to take it off. */
export const Chip = ({
  icon,
  children,
  on,
  onRemove,
  title,
}: {
  readonly icon?: IconName;
  readonly children: ReactNode;
  readonly on?: boolean;
  readonly onRemove?: () => void;
  readonly title?: string;
}) => (
  <span className={on ? "k-chip on" : "k-chip"} title={title}>
    {icon ? <Icon name={icon} /> : null}
    <span>{children}</span>
    {onRemove ? (
      <button
        type="button"
        // Its words name what goes; a chip drawn with more than words is named by the button alone.
        aria-label={KIT_WORDS.takeOff(
          typeof children === "string" || typeof children === "number" ? children : undefined,
        )}
        onClick={onRemove}
      >
        <Icon name="close" />
      </button>
    ) : null}
  </span>
);

/** A run of thumbnails, then "+N" for the rest. */
export const Thumbs = ({
  srcs,
  total,
  size = "sm",
}: {
  readonly srcs: readonly string[];
  /** How many there are in all; the rest after those shown read "+N". */
  readonly total?: number;
  readonly size?: "sm" | "md";
}) => {
  const more = (total ?? srcs.length) - srcs.length;
  return (
    <span className={`k-thumbs ${size}`}>
      {srcs.map((src) => (
        <img key={src} src={src} alt="" loading="lazy" decoding="async" />
      ))}
      {more > 0 ? <span className="k-more">{`+${more}`}</span> : null}
    </span>
  );
};

/** An info icon whose hover says what a sentence on the screen would have. */
export const Tip = ({
  text,
  icon = "info",
}: {
  readonly text: string;
  readonly icon?: IconName;
}) => (
  <Hint text={text} className="k-tip">
    <Icon name={icon} />
  </Hint>
);

/** The one way back, named for where it goes. */
export const BackTo = ({ to, onBack }: { readonly to: string; readonly onBack: () => void }) => (
  <button
    type="button"
    className="k-back"
    onClick={onBack}
    aria-label={KIT_WORDS.backTo(to)}
    title={KIT_WORDS.backKey}
  >
    <Icon name="left" />
    <span>{to}</span>
  </button>
);

/**
 * Closes a box on Escape pressed inside it, before the panel's own Escape steps back a screen: a
 * question, a sheet or a list that opened over a screen hears the key first, being inside it.
 */
export const useEscape = (
  box: { readonly current: HTMLElement | null },
  close: () => void,
): void => {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  });
};

/**
 * Runs one step at a time for a button: busy while it runs, a second press let go, and a failure
 * said in the caller's own way (nothing, as the step starts). An answer that comes after the
 * screen has gone sets nothing.
 */
export const useBusy = (
  said: (failure: string | undefined) => void,
): readonly [busy: boolean, run: (step: () => Promise<void>) => Promise<void>] => {
  const [busy, setBusy] = useState(false);
  const going = useRef(false);
  const here = useRef(true);
  const say = useRef(said);
  useEffect(() => {
    say.current = said;
  });
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const run = async (step: () => Promise<void>): Promise<void> => {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    say.current(undefined);
    try {
      await step();
    } catch (e) {
      if (here.current) say.current((e as Error).message);
    } finally {
      going.current = false;
      if (here.current) setBusy(false);
    }
  };
  return [busy, run];
};
