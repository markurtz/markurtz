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
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Edit,
  type NoPage,
  type PageLink,
  type PageView,
  readPage,
  readPages,
  writePage,
} from "./api.ts";
import { Icon } from "./icon.tsx";
import { cardOf, Outline, showOnSite, targetOf } from "./outline.tsx";
import { EntryScreen } from "./structure/EntryScreen.tsx";
import { entryOf } from "./structure/EntryList.tsx";
import { PageRows, takeGrip } from "./structure/PageRows.tsx";
import {
  ChecksContext,
  type EditorProps,
  editorOf,
  type MakeEdits,
  footOf,
  listPartsOf,
  menuOf,
  rowToolsOf,
  screenOf,
  searchPartsOf,
  SETTINGS,
  WideContext,
  type InnerBack,
} from "./registry.ts";
import { isField } from "./reload.ts";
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
  /**
   * Hears why the site can't draw the page since a write (undefined once it can); gives the way to
   * stop.
   */
  readonly onProblem?: (heard: (problem: string | undefined) => void) => () => void;
}

/** What the toolbar's keys ask of the panel. */
export interface PanelKeys {
  /** Steps back a screen; false on the first screen, where Escape closes the panel. */
  readonly back: () => boolean;
  /** Opens Search. */
  readonly search: () => void;
}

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
    // Never from a field being typed in: its words come first.
    const root = ref.current?.getRootNode();
    const typing =
      root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null;
    if (focus && !isField(typing)) ref.current?.focus({ preventScroll: true });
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

/**
 * Why a row's checks fail, on its screen: each in amber, Publish waits for it; a held mark only
 * warns.
 */
const RowChecks = ({ row }: { readonly row: string }) => {
  const checks = useContext(ChecksContext).filter((f) => f.row === row);
  if (checks.length === 0) return null;
  return (
    <ul className="checks" aria-label={WORDS.checks}>
      {checks.map((f) => (
        <li key={`${f.warn ? "held" : "fails"} ${f.message}`} data-warn={f.warn ? "" : undefined}>
          {f.message}
        </li>
      ))}
    </ul>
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
const HeadMenu = ({
  onPick,
  button,
}: {
  readonly onPick: (id: string) => void;
  /** The menu's button, which takes the focus again back from one of its screens. */
  readonly button: RefObject<HTMLButtonElement | null>;
}) => {
  const items = menuOf();
  const [open, setOpen] = useState<"first" | "last">();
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
  }, [open, button]);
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

export const Panel = ({ address, onClose, onChanged, onKeys, onProblem }: PanelProps) => {
  const [page, setPage] = useState<PageView | NoPage>();
  const [unread, setUnread] = useState<string>();
  const [place, setPlace] = useState<Place>(() => readPlace(address));
  const [size, setSize] = useState<Size>(readSize);
  // Screens asking for Wide now (a map, a table), and the Wide button's press while one asks.
  const [asking, setAsking] = useState(0);
  const [pressed, setPressed] = useState<boolean>();
  const askWide = useCallback((): (() => void) => {
    setAsking((n) => n + 1);
    return () => {
      setAsking((n) => n - 1);
    };
  }, []);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the press holds only while a screen asks
    if (asking === 0) setPressed(undefined);
  }, [asking]);
  const wide = pressed ?? (size.wide || asking > 0);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // Each write made and each content file heard changing, for the screens that read again on it.
  const [changed, setChanged] = useState(0);
  const view = useViewWidth();
  const width = shownWidth({ ...size, wide }, view);

  // The row stepped back from, whose button takes the focus again on the list.
  const [cameFrom, setCameFrom] = useState<string>();
  // A row's editor showing one of its own screens, which Back steps out of first.
  const [inner, setInner] = useState<InnerBack>();
  // Back from Search or a menu screen, the head's button that opened it takes the focus again.
  const [backTo, setBackTo] = useState<"search" | "opener">();
  const searchButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  // What opened a tool's screen (the Menu button, a part of the foot), to take the focus back.
  const [opener, setOpener] = useState<HTMLElement>();

  // Why the site can't draw the page, on the row being edited as it was written (else Details).
  const [problem, setProblem] = useState<{ readonly text: string; readonly row: string }>();
  const editing = useRef("details");
  useEffect(() => {
    editing.current = place.screen.name === "row" ? place.screen.row : "details";
  }, [place.screen]);
  useEffect(
    () =>
      onProblem?.((text) =>
        setProblem(text === undefined ? undefined : { text, row: editing.current }),
      ),
    [onProblem],
  );
  const go = useCallback(
    (next: Screen): void => {
      const was = place.screen;
      if (next.name === "tool" && was.name !== "tool") {
        let at = document.activeElement;
        while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
        setOpener(at instanceof HTMLElement ? at : undefined);
      }
      setCameFrom(was.name === "row" && next.name === "page" ? was.row : undefined);
      setBackTo(
        next.name !== "page"
          ? undefined
          : was.name === "search"
            ? "search"
            : was.name === "tool"
              ? "opener"
              : undefined,
      );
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
        setChanged((n) => n + 1);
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
    (edits: readonly Edit[] | MakeEdits): void => {
      const write = async (): Promise<void> => {
        const now = latest.current;
        if (now?.file === undefined) return;
        // Edits made from the page as the writes before left it; none, when what they name is gone.
        const list = typeof edits === "function" ? edits(now) : edits;
        if (list === undefined) return;
        setStatus({ kind: "saving" });
        try {
          const wrote = await writePage(address, now.stamp, list);
          if (wrote.ok) {
            latest.current = wrote.page;
            setPage(wrote.page);
            setStatus({ kind: "saved" });
            setChanged((n) => n + 1);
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
  // A screen Settings lists steps back to Settings; any other to the page's list.
  const toSettings = tool?.settings === true && screenOf(SETTINGS) !== undefined;
  const toolBack: Screen = useMemo(
    () => (toSettings ? { name: "tool", tool: SETTINGS } : { name: "page" }),
    [toSettings],
  );
  // A card-only entry of a list page, whose details open from its row.
  const entry = asked.name === "row" && page?.file ? entryOf(asked.row) : undefined;
  // A row gone from the page (taken out in another place) shows the list, as does a screen no
  // part offers.
  const gone =
    (asked.name === "row" && page?.file !== undefined && !row && entry === undefined) ||
    (asked.name === "tool" && !tool);
  const screen: Screen = useMemo(() => (gone ? { name: "page" } : asked), [gone, asked]);
  // Found again with each read of the page: the site may have drawn it anew.
  const target = useMemo(
    () =>
      row
        ? targetOf(row)
        : entry !== undefined
          ? cardOf({ folder: entry, address: `/${entry}` })
          : null,
    [row, entry],
  );
  useEffect(() => {
    if (target) showOnSite(target);
  }, [target]);

  useLayoutEffect(() => {
    if (backTo && screen.name === "page")
      (backTo === "search"
        ? searchButton.current
        : opener?.isConnected
          ? opener
          : menuButton.current
      )?.focus({ preventScroll: true });
  }, [backTo, screen.name, opener]);

  // Escape steps back a screen; ⌘K opens Search.
  useEffect(() => {
    onKeys({
      back: () => {
        if (screen.name === "row" && inner) {
          inner.back();
          return true;
        }
        const back = screen.name === "tool" ? toolBack : backOf(screen);
        if (back) go(back);
        return back !== undefined;
      },
      search: () => go({ name: "search" }),
    });
  }, [onKeys, screen, go, toolBack, inner]);
  useEffect(() => () => onKeys(undefined), [onKeys]);

  const title = page?.file ? page.title || page.file : WORDS.name;
  const typing = place.typing;

  // The checks failing on the page: the page's own checks, and the row the site
  // couldn't draw the page after.
  const failed: NonNullable<PageView["failed"]> = [
    ...(page?.file ? (page.failed ?? NO_FAILS) : NO_FAILS),
    ...(problem ? [{ row: problem.row, message: WORDS.refused(problem.text) }] : []),
  ];
  const body = (() => {
    if (unread) return <p className="quiet">{`${WORDS.unread}: ${unread}`}</p>;
    if (!page) return <p className="quiet">{WORDS.loading}</p>;
    if (screen.name === "search")
      return <Search title={title} go={go} onBack={() => go({ name: "page" })} />;
    if (tool)
      return (
        <>
          <Back
            to={toolBack.name === "tool" ? (screenOf(SETTINGS)?.name ?? title) : title}
            onBack={() => go(toolBack)}
          />
          <Heading text={tool.name} />
          {createElement(tool.Screen, {
            address,
            page: page.file ? page : undefined,
            go,
            changed,
          })}
        </>
      );
    if (!page.file)
      return (
        <>
          <Heading text={WORDS.name} />
          <p className="quiet">{WORDS.nothing}</p>
        </>
      );
    if (entry !== undefined)
      return (
        <>
          <Back to={title} onBack={() => go({ name: "page" })} />
          <EntryScreen folder={entry} typing={typing} onTyping={onTyping} />
        </>
      );
    if (row)
      return (
        <>
          <Back to={inner?.to ?? title} onBack={inner ? inner.back : () => go({ name: "page" })} />
          <Heading text={rowWords(row).name} />
          <RowChecks row={row.id} />
          <RowEditor
            page={page}
            row={row}
            save={save}
            saveBy={save}
            typing={typing}
            onTyping={onTyping}
            go={go}
            inner={setInner}
          />
          {rowToolsOf(row.kind).map(({ id, Part }) => (
            <Part key={id} page={page} row={row} save={save} typing={typing} onTyping={onTyping} />
          ))}
        </>
      );
    return (
      <>
        {/* A row just moved keeps the focus on its grip, which PageRows puts back. */}
        <Heading
          text={title}
          focus={
            cameFrom === undefined && backTo === undefined && takeGrip(page.address) === undefined
          }
        />
        {listPartsOf().map(({ id, Part }) => (
          <Part key={id} address={address} page={page} go={go} changed={changed} />
        ))}
        <PageRows page={page} cameFrom={cameFrom} go={go} save={save} saveBy={save} />
      </>
    );
  })();

  const feet = footOf();
  const shown = page?.file ? page : undefined;
  return (
    <WideContext value={askWide}>
      <ChecksContext value={failed}>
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
              <HeadMenu button={menuButton} onPick={(id) => go({ name: "tool", tool: id })} />
              <button
                type="button"
                className="tool"
                aria-label={WORDS.wide}
                aria-pressed={wide}
                title={WORDS.wide}
                onClick={() => {
                  if (asking > 0) setPressed(!wide);
                  resize({ ...size, wide: !wide });
                }}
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
            {problem ? (
              <output className="status" data-status="refused">
                {WORDS.refused(problem.text)}
              </output>
            ) : (
              <output className="status" data-status={status.kind}>
                {statusWords(status)}
              </output>
            )}
            {feet.length > 0 ? (
              <div className="foot-parts">
                {feet.map(({ id, Part }) => (
                  <Part key={id} address={address} page={shown} go={go} changed={changed} />
                ))}
              </div>
            ) : null}
          </footer>
        </section>
      </ChecksContext>
    </WideContext>
  );
};
