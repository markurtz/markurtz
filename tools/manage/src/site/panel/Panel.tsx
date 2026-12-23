// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel: one labeled region floating at the right edge of the site, about the page the site
 * shows. Its first screen lists what can change on the page; picking a row steps to its fields,
 * outlines it on the site and scrolls there, and Back (or Escape) returns. It never goes deeper than
 * two steps. The head names the page and holds Search, Wide and Close; the foot says how the
 * last write went. Its edge drags (or takes the arrow keys) to set its width, kept between launches.
 *
 * @module
 */

import {
  createElement,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { icon } from "@markurtz/icons";
import {
  type Edit,
  type NoPage,
  type PageLink,
  type PageView,
  readPage,
  readPages,
  writePage,
} from "./api.ts";
import { Outline, showOnSite, targetOf } from "./outline.tsx";
import {
  ChecksContext,
  type EditorProps,
  editorOf,
  footOf,
  listPartsOf,
  menuOf,
  rowToolsOf,
  screenOf,
  searchPartsOf,
} from "./registry.ts";
import {
  backOf,
  keepPlace,
  keepSize,
  maxWidth,
  MIN_WIDTH,
  type Place,
  readPlace,
  readSize,
  type Screen,
  type Size,
  shownWidth,
  type Status,
  STEP,
  type Typing,
} from "./state.ts";
import { rowWords, WORDS } from "./words.ts";

/** What the toolbar app hands the panel. */
export interface PanelProps {
  /** The address the site shows. */
  readonly address: string;
  /** Closes the panel (the toolbar's button). */
  readonly onClose: () => void;
  /** Hears a content file change, by its path under the content folder; gives the way to stop. */
  readonly onChanged: (heard: (file: string) => void) => () => void;
  /**
   * Hands the toolbar's keys what they do in the panel (Escape steps back, ⌘K opens Search), and
   * takes it back (undefined) as the panel goes.
   */
  readonly onKeys: (keys: PanelKeys | undefined) => void;
}

/** What the toolbar's keys ask of the panel. */
export interface PanelKeys {
  /** Steps back a screen; false on the first screen, where Escape closes the panel. */
  readonly back: () => boolean;
  /** Opens Search. */
  readonly search: () => void;
}

/** An icon from the brand's set, as the panel draws it. */
const Icon = ({ name }: { readonly name: string }) => (
  // The library's own markup: its glyphs, decorative here, the button carries the name.
  <span className="icon-box" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(name) }} />
);

/** No checks failing. */
const NO_FAILS: NonNullable<PageView["failed"]> = [];

/** What the foot says of the last write. */
const statusWords = (status: Status): string => {
  switch (status.kind) {
    case "saving":
      return WORDS.saving;
    case "saved":
      return WORDS.saved;
    case "failed":
      return `${WORDS.failed}: ${status.message}`;
    case "clash":
      return WORDS.clash;
    default:
      return "";
  }
};

/** Hears the window change width. */
const useViewWidth = (): number => {
  const [view, setView] = useState(globalThis.innerWidth);
  useEffect(() => {
    const heard = (): void => setView(globalThis.innerWidth);
    globalThis.addEventListener("resize", heard);
    return () => globalThis.removeEventListener("resize", heard);
  }, []);
  return view;
};

/** The panel's edge: dragged, or moved with the arrow keys, Home and End, it sets the width. */
const Edge = ({
  width,
  max,
  onWidth,
}: {
  readonly width: number;
  readonly max: number;
  readonly onWidth: (width: number) => void;
}) => {
  const from = useRef<{ x: number; width: number }>(undefined);
  const to = (w: number): void => onWidth(Math.round(Math.min(max, Math.max(MIN_WIDTH, w))));
  const keys = (e: KeyboardEvent<HTMLDivElement>): void => {
    const by: Record<string, number> = { ArrowLeft: STEP, ArrowRight: -STEP };
    if (e.key in by) to(width + (by[e.key] as number));
    else if (e.key === "Home") to(MIN_WIDTH);
    else if (e.key === "End") to(max);
    else return;
    e.preventDefault();
  };
  // The WAI-ARIA window splitter: a focusable separator with its value. An <hr> can't hold the
  // line drawn while it's held, so it's a div with the role.
  /* oxlint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/prefer-tag-over-role -- a focusable separator is a widget */
  return (
    <div
      className="edge"
      role="separator"
      aria-orientation="vertical"
      aria-label={WORDS.resize}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      onKeyDown={keys}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, width };
      }}
      onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
        if (from.current) to(from.current.width - (e.clientX - from.current.x));
      }}
      onPointerUp={() => {
        from.current = undefined;
      }}
    />
  );
  /* oxlint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/prefer-tag-over-role */
};

/** Puts the focus on an element as it is drawn, when asked to. */
const useFocusOnDraw = <T extends HTMLElement>(focus: boolean) => {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return ref;
};

/** A heading that takes the focus as it is drawn, unless something else on its screen does. */
const FocusedHeading = ({ text, focus }: { readonly text: string; readonly focus: boolean }) => {
  const ref = useFocusOnDraw<HTMLHeadingElement>(focus);
  return (
    <h2 className="screen-title" tabIndex={-1} ref={ref}>
      {text}
    </h2>
  );
};

/**
 * The screen's heading, which takes the focus as the screen changes (drawn anew for each), unless
 * `focus` is false: a screen that puts it elsewhere.
 */
const Heading = ({ text, focus = true }: { readonly text: string; readonly focus?: boolean }) => (
  <FocusedHeading key={text} text={text} focus={focus} />
);

/** A row of the page's list; the one stepped back from takes the focus again. */
const RowButton = ({
  focus,
  onClick,
  children,
}: {
  readonly focus: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) => {
  const ref = useFocusOnDraw<HTMLButtonElement>(focus);
  return (
    <button type="button" className="row" ref={ref} onClick={onClick}>
      {children}
    </button>
  );
};

/** The way back to the page's list. */
const Back = ({ to, onBack }: { readonly to: string; readonly onBack: () => void }) => (
  <button type="button" className="back" onClick={onBack} aria-label={`${WORDS.back} to ${to}`}>
    <Icon name="arrow-left" />
    <span>{WORDS.back}</span>
  </button>
);

/** Search: every page, by title or address, each a link the site goes to. */
const Search = ({
  onBack,
  title,
  go,
}: {
  readonly onBack: () => void;
  readonly title: string;
  readonly go: (screen: Screen) => void;
}) => {
  const [pages, setPages] = useState<PageLink[]>();
  const [query, setQuery] = useState("");
  // Search is for typing: its box takes the focus.
  const box = useFocusOnDraw<HTMLInputElement>(true);
  useEffect(() => {
    let live = true;
    const list = async (): Promise<void> => {
      const found = await readPages().catch((): PageLink[] => []);
      if (live) setPages(found);
    };
    void list();
    return () => {
      live = false;
    };
  }, []);
  const q = query.trim().toLowerCase();
  const found = (pages ?? []).filter(
    (p) => !q || p.title.toLowerCase().includes(q) || p.address.includes(q),
  );
  return (
    <>
      <Back to={title} onBack={onBack} />
      <Heading text={WORDS.searchLabel} focus={false} />
      <input
        ref={box}
        className="search-box"
        type="search"
        aria-label={WORDS.searchLabel}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {pages && found.length === 0 ? <p className="quiet">{WORDS.searchNone}</p> : null}
      <ul className="links" aria-label={WORDS.searchLabel}>
        {found.slice(0, 50).map((p) => (
          <li key={p.address}>
            <a href={p.address}>
              <span className="row-name">{p.title}</span>
              <span className="row-detail">{p.address}</span>
            </a>
          </li>
        ))}
      </ul>
      {searchPartsOf().map(({ id, Part }) => (
        <Part key={id} query={query.trim()} go={go} />
      ))}
    </>
  );
};

/**
 * The head's menu: a WAI-ARIA menu button. It opens on click, Enter, Space or ↓ with its first item
 * focused (↑ the last); the arrows, Home and End move between items, Escape or Tab closes it, and
 * Escape gives the focus back to the button.
 */
const HeadMenu = ({ onPick }: { readonly onPick: (id: string) => void }) => {
  const items = menuOf();
  const [open, setOpen] = useState<"first" | "last">();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const all = list.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]");
    (open === "first" ? all?.[0] : all?.[all.length - 1])?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    // A press anywhere else closes it; the panel is in a shadow root, so its path is asked.
    const away = (e: Event): void => {
      const path = e.composedPath();
      if (
        !path.includes(list.current as EventTarget) &&
        !path.includes(button.current as EventTarget)
      )
        setOpen(undefined);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  if (items.length === 0) return null;
  const close = (focus: boolean): void => {
    setOpen(undefined);
    if (focus) button.current?.focus({ preventScroll: true });
  };
  const moveIn = (e: KeyboardEvent<HTMLUListElement>): void => {
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const at = all.indexOf(e.target as HTMLButtonElement);
    const to: Record<string, number> = {
      ArrowDown: (at + 1) % all.length,
      ArrowUp: (at - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    };
    if (e.key in to) all[to[e.key] as number]?.focus({ preventScroll: true });
    else if (e.key === "Escape") close(true);
    else if (e.key === "Tab") close(false);
    else return;
    if (e.key !== "Tab") e.preventDefault();
    // Escape here closes the menu only: the panel's own Escape (a step back) never hears it.
    e.stopPropagation();
  };
  return (
    <div className="menu-box">
      <button
        type="button"
        className="tool"
        ref={button}
        id="manage-menu-button"
        aria-label={WORDS.menu}
        title={WORDS.menu}
        aria-haspopup="menu"
        aria-expanded={open !== undefined}
        aria-controls="manage-menu"
        onClick={() => (open ? close(false) : setOpen("first"))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(e.key === "ArrowDown" ? "first" : "last");
          }
        }}
      >
        <Icon name="menu" />
      </button>
      {open ? (
        <ul
          className="menu"
          id="manage-menu"
          role="menu"
          aria-labelledby="manage-menu-button"
          ref={list}
          onKeyDown={moveIn}
        >
          {items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setOpen(undefined);
                  onPick(item.id);
                }}
              >
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

/** The row's editor, as its part registered it, or word that it has none yet. */
const RowEditor = (props: EditorProps) => {
  const editor = editorOf(props.row.kind);
  return editor ? createElement(editor, props) : <p className="quiet">{WORDS.noFields}</p>;
};

export const Panel = ({ address, onClose, onChanged, onKeys }: PanelProps) => {
  const [page, setPage] = useState<PageView | NoPage>();
  const [unread, setUnread] = useState<string>();
  const [place, setPlace] = useState<Place>(() => readPlace(address));
  const [size, setSize] = useState<Size>(readSize);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const view = useViewWidth();
  const width = shownWidth(size, view);

  // The row stepped back from, whose button takes the focus again on the list.
  const [cameFrom, setCameFrom] = useState<string>();
  // Back from Search, the head's Search button takes the focus again.
  const [fromSearch, setFromSearch] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const go = useCallback(
    (next: Screen): void => {
      const was = place.screen;
      setCameFrom(was.name === "row" && next.name === "page" ? was.row : undefined);
      setFromSearch(was.name === "search" && next.name === "page");
      const now = { address, screen: next };
      keepPlace(now);
      setPlace(now);
    },
    [address, place.screen],
  );
  const onTyping = useCallback(
    (typing: Typing | undefined): void => {
      setPlace((was) => {
        const now = { address, screen: was.screen, ...(typing ? { typing } : {}) };
        keepPlace(now);
        return now;
      });
    },
    [address],
  );
  const resize = (next: Size): void => {
    keepSize(next);
    setSize(next);
  };

  // The page, read again when its document or media record changes outside a write of the panel's.
  const latest = useRef<PageView | NoPage>(undefined);
  useEffect(() => {
    latest.current = page;
  }, [page]);
  const read = useCallback(async (): Promise<void> => {
    try {
      const p = await readPage(address);
      latest.current = p;
      setUnread(undefined);
      setPage(p);
    } catch (e) {
      setUnread(e instanceof Error ? e.message : String(e));
    }
  }, [address]);
  // Reading the page is the panel's tie to the tool: its answer sets state when it comes.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- an outside system, read once per address
    void read();
  }, [read]);
  useEffect(
    () =>
      onChanged((file) => {
        const now = latest.current;
        if (now?.file === undefined) return void read();
        const folder = now.folder ? `${now.folder}/` : "";
        if (file === now.file || file === `${folder}media.yaml`) void read();
        return undefined;
      }),
    [onChanged, read],
  );

  // Writes go one after another, each over the version the last one left.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(
    (edits: readonly Edit[]): void => {
      const write = async (): Promise<void> => {
        const now = latest.current;
        if (now?.file === undefined) return;
        setStatus({ kind: "saving" });
        try {
          const wrote = await writePage(address, now.stamp, edits);
          if (wrote.ok) {
            latest.current = wrote.page;
            setPage(wrote.page);
            setStatus({ kind: "saved" });
          } else if (wrote.clash) {
            latest.current = wrote.page;
            setPage(wrote.page);
            setStatus({ kind: "clash" });
          } else setStatus({ kind: "failed", message: wrote.message });
        } catch (e) {
          setStatus({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
        }
      };
      queue.current = queue.current.then(write);
    },
    [address],
  );

  const asked = place.screen;
  const row =
    asked.name === "row" && page?.file ? page.rows.find((r) => r.id === asked.row) : undefined;
  const tool = asked.name === "tool" ? screenOf(asked.tool) : undefined;
  // A row gone from the page (taken out in another place) shows the list, as does a screen no
  // part offers.
  const gone =
    (asked.name === "row" && page?.file !== undefined && !row) || (asked.name === "tool" && !tool);
  const screen: Screen = useMemo(() => (gone ? { name: "page" } : asked), [gone, asked]);
  // Found again with each read of the page: the site may have drawn it anew.
  const target = useMemo(() => (row ? targetOf(row) : null), [row]);
  useEffect(() => {
    if (target) showOnSite(target);
  }, [target]);

  useLayoutEffect(() => {
    if (fromSearch && screen.name === "page") searchButton.current?.focus({ preventScroll: true });
  }, [fromSearch, screen.name]);

  // Escape steps back a screen; ⌘K opens Search.
  useEffect(() => {
    onKeys({
      back: () => {
        const back = backOf(screen);
        if (back) go(back);
        return back !== undefined;
      },
      search: () => go({ name: "search" }),
    });
  }, [onKeys, screen, go]);
  useEffect(() => () => onKeys(undefined), [onKeys]);

  const title = page?.file ? page.title || page.file : WORDS.name;
  const typing = place.typing;

  const body = (() => {
    if (unread) return <p className="quiet">{`${WORDS.unread}: ${unread}`}</p>;
    if (!page) return <p className="quiet">{WORDS.loading}</p>;
    if (screen.name === "search")
      return <Search title={title} go={go} onBack={() => go({ name: "page" })} />;
    if (tool)
      return (
        <>
          <Back to={title} onBack={() => go({ name: "page" })} />
          <Heading text={tool.name} />
          {createElement(tool.Screen, { address, page: page.file ? page : undefined, go })}
        </>
      );
    if (!page.file)
      return (
        <>
          <Heading text={WORDS.name} />
          <p className="quiet">{WORDS.nothing}</p>
        </>
      );
    if (row)
      return (
        <>
          <Back to={title} onBack={() => go({ name: "page" })} />
          <Heading text={rowWords(row).name} />
          <RowEditor page={page} row={row} save={save} typing={typing} onTyping={onTyping} />
          {rowToolsOf(row.kind).map(({ id, Part }) => (
            <Part key={id} page={page} row={row} save={save} typing={typing} onTyping={onTyping} />
          ))}
        </>
      );
    return (
      <>
        <Heading text={title} focus={cameFrom === undefined && !fromSearch} />
        {listPartsOf().map(({ id, Part }) => (
          <Part key={id} address={address} page={page} go={go} />
        ))}
        <ul className="rows" aria-label={WORDS.rows}>
          {page.rows.map((r) => {
            const words = rowWords(r);
            return (
              <li key={r.id}>
                <RowButton focus={r.id === cameFrom} onClick={() => go({ name: "row", row: r.id })}>
                  <span className="row-name">{words.name}</span>
                  {words.detail ? <span className="row-detail">{words.detail}</span> : null}
                  <Icon name="arrow-right" />
                </RowButton>
              </li>
            );
          })}
        </ul>
      </>
    );
  })();

  const feet = footOf();
  const shown = page?.file ? page : undefined;
  return (
    <ChecksContext value={shown?.failed ?? NO_FAILS}>
      <Outline target={target} />
      <section className="panel" aria-label={WORDS.name} style={{ width }}>
        <Edge
          width={width}
          max={maxWidth(view)}
          onWidth={(w) => resize({ width: w, wide: false })}
        />
        <header className="head">
          <div className="names">
            <p className="brand">{WORDS.name}</p>
            {page?.file ? <p className="page-name">{title}</p> : null}
          </div>
          <div className="head-tools">
            <button
              type="button"
              className="tool"
              ref={searchButton}
              aria-label={WORDS.search}
              title={`${WORDS.search} (⌘K)`}
              onClick={() => go({ name: "search" })}
            >
              <Icon name="search" />
            </button>
            <HeadMenu onPick={(id) => go({ name: "tool", tool: id })} />
            <button
              type="button"
              className="tool"
              aria-label={WORDS.wide}
              aria-pressed={size.wide}
              title={WORDS.wide}
              onClick={() => resize({ ...size, wide: !size.wide })}
            >
              <Icon name="monitor" />
            </button>
            <button
              type="button"
              className="tool"
              aria-label={WORDS.close}
              title={`${WORDS.close} (⌥E)`}
              onClick={onClose}
            >
              <Icon name="x" />
            </button>
          </div>
        </header>
        {/* A screen of its own each time, so a new one opens at its top, its Back in view. */}
        <div
          className="screen"
          data-screen={screen.name}
          key={`${screen.name}:${screen.name === "row" ? screen.row : ""}:${screen.name === "tool" ? screen.tool : ""}`}
        >
          {body}
        </div>
        <footer className="foot">
          <output className="status" data-status={status.kind}>
            {statusWords(status)}
          </output>
          {feet.length > 0 ? (
            <div className="foot-parts">
              {feet.map(({ id, Part }) => (
                <Part key={id} address={address} page={shown} go={go} />
              ))}
            </div>
          ) : null}
        </footer>
      </section>
    </ChecksContext>
  );
};
