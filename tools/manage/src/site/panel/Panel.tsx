// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel: one labeled region docked at the right edge of the window, about the page the site
 * shows, with the site narrowing beside it. Its first screen follows the page: Top, then Body;
 * picking a row steps to its fields, outlines it on the site and scrolls there, and Back (named
 * for where it goes, or Escape) returns. It never goes deeper than two steps. The head names where
 * it is and holds Search, the menu, the width (Panel, Wide or Full, kept between launches) and
 * Close; the foot says Saved, with Changes and Publish.
 *
 * @module
 */

import {
  Fragment,
  createElement,
  type KeyboardEvent,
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
import { Icon } from "./kit/icons.tsx";
import {
  type Dock,
  DockContext,
  dockWidth,
  keepDock,
  nextDock,
  readDock,
  useDockedSite,
} from "./kit/dock.ts";
import { BackTo } from "./kit/parts.tsx";
import { cardOf, Outline, showOnSite, targetOf } from "./outline.tsx";
import { TypingContext } from "./fields/typed.tsx";
import { EntryForm, EntryScreen } from "./structure/EntryScreen.tsx";
import { entryOf } from "./structure/EntryList.tsx";
import { isListedEntry, listsEntries, PageRows, takeMoved } from "./structure/PageRows.tsx";
import {
  ChangedContext,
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
  type InnerBack,
} from "./registry.ts";
import { isKept } from "./reload.ts";
import { UnsavedContext } from "./unsaved.ts";
import { dropFocus, focusHeld } from "./structure/kept.ts";
import {
  backOf,
  keepPlace,
  type Place,
  readPlace,
  type Screen,
  type Status,
  type Typing,
} from "./state.ts";
import { rowHeading, WORDS } from "./words.ts";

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
  /** Steps to a screen of the page shown: what a button on the site asks of an open panel. */
  readonly show: (screen: Screen) => void;
}

/** No checks failing. */
const NO_FAILS: NonNullable<PageView["failed"]> = [];

/** The section a page sits in, by its address: "Studio" for /studio/albums/antarctica/. */
const sectionOf = (address: string): string | undefined => {
  const first = address.split("/").find(Boolean);
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : undefined;
};

/** How many of the pages Search found it lists. */
const SEARCH_MOST = 50;

/** What the foot says of the last write. */
const statusWords = (status: Status): string => {
  switch (status.kind) {
    case "idle":
    case "saved":
      return WORDS.saved;
    case "saving":
      return WORDS.saving;
    case "failed":
      return `${WORDS.failed}: ${status.message}`;
    case "clash":
      return WORDS.clash;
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

/** Puts the focus on an element as it is drawn, when asked to. */
const useFocusOnDraw = <T extends HTMLElement>(focus: boolean) => {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    // Never from a field being typed in, or a choice just made: the reload puts it back there.
    const root = ref.current?.getRootNode();
    const typing =
      root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null;
    if (focus && !isKept(typing) && !focusHeld()) ref.current?.focus({ preventScroll: true });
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
  // A fact to confirm shows once, on its field.
  const checks = useContext(ChecksContext).filter((f) => f.row === row && !f.fill);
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

/** The one way back, named for where it goes. */
const Back = BackTo;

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
  /** Why the pages couldn't be read, when they couldn't. */
  const [unread, setUnread] = useState<string>();
  const [query, setQuery] = useState("");
  // Search is for typing: its box takes the focus.
  const box = useFocusOnDraw<HTMLInputElement>(true);
  useEffect(() => {
    let live = true;
    const list = async (): Promise<void> => {
      try {
        const found = await readPages();
        if (live) setPages(found);
      } catch (error) {
        if (live) setUnread(error instanceof Error ? error.message : String(error));
      }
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
  const results = useRef<HTMLUListElement>(null);
  /** The results' links, in order. */
  const links = (): HTMLAnchorElement[] => [...(results.current?.querySelectorAll("a") ?? [])];
  // By keyboard: Enter in the box opens the first result, ↓ steps into them.
  const fromBox = (e: KeyboardEvent<HTMLInputElement>): void => {
    const [first] = links();
    // Enter that picks a character from the input method's list isn't Enter on the box.
    if (!first || e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      first.click();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      first.focus();
    }
  };
  // ↑ and ↓ move through the results; ↑ from the first goes back to the box.
  const inResults = (e: KeyboardEvent<HTMLAnchorElement>): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = links();
    const at = all.indexOf(e.currentTarget);
    e.preventDefault();
    const to = e.key === "ArrowDown" ? Math.min(at + 1, all.length - 1) : at - 1;
    (to < 0 ? box.current : all[to])?.focus();
  };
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
        onKeyDown={fromBox}
      />
      {unread === undefined ? null : <p role="alert">{WORDS.searchUnread(unread)}</p>}
      {pages && found.length === 0 ? <p className="quiet">{WORDS.searchNone}</p> : null}
      {found.length > SEARCH_MOST ? (
        <p className="quiet">{WORDS.searchSome(SEARCH_MOST, found.length)}</p>
      ) : null}
      <ul className="links" aria-label={WORDS.searchLabel} ref={results}>
        {found.slice(0, SEARCH_MOST).map((p) => (
          <li key={p.address}>
            <a href={p.address} onKeyDown={inResults}>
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
        aria-controls={open ? "manage-menu" : undefined}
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
  const [dock, setDock] = useState<Dock>(readDock);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // Writes that failed, by the fact each was for, with why: the edit is gone, so until that fact
  // is written the foot keeps saying so, whatever else is saved after.
  const [lost, setLost] = useState<ReadonlyMap<string, string>>(new Map());
  // Values the forms hold unsaved, by form: while any are held, the foot doesn't say Saved.
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, number>>(new Map());
  const tellUnsaved = useCallback(
    (form: string, n: number) =>
      setUnsaved((was) => {
        if ((was.get(form) ?? 0) === n) return was;
        const now = new Map(was);
        if (n) now.set(form, n);
        else now.delete(form);
        return now;
      }),
    [],
  );
  const unsavedCount = [...unsaved.values()].reduce((a, b) => a + b, 0);
  // Each write made and each content file heard changing, for the screens that read again on it.
  const [changed, setChanged] = useState(0);
  const view = useViewWidth();
  const width = dockWidth(dock, view);
  // A window too narrow for the site beside the panel gives the panel all of it: then the site can
  // be seen with the panel set aside, kept as it is, until Back to the panel.
  const crowded = dockWidth("panel", view) >= view;
  const [aside, setAside] = useState(false);
  const peeking = aside && crowded;
  useDockedSite(peeking ? "panel" : dock, peeking ? 0 : width);
  const backButton = useRef<HTMLButtonElement>(null);
  const seeButton = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const setPanelAside = (on: boolean): void => {
    toggled.current = true;
    setAside(on);
  };
  useEffect(() => {
    // The focus goes with the panel: to Back to the panel, or to See the site again.
    if (!toggled.current) return;
    toggled.current = false;
    (peeking ? backButton : seeButton).current?.focus();
  }, [peeking]);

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
      // A focus kept across the last reload was for the screen it came back to, not this one.
      dropFocus();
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
  const widen = (): void => {
    const next = nextDock(dock);
    keepDock(next);
    setDock(next);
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
        const facts = list.map((e) => JSON.stringify(e.path));
        /** Says why the write failed, and keeps it said for the facts it was for. */
        const fail = (message: string): void => {
          setStatus({ kind: "failed", message });
          setLost((was) => new Map([...was, ...facts.map((f) => [f, message] as const)]));
        };
        try {
          const wrote = await writePage(address, now.stamp, list);
          if (wrote.ok) {
            latest.current = wrote.page;
            setPage(wrote.page);
            setStatus({ kind: "saved" });
            setLost((was) =>
              facts.some((f) => was.has(f))
                ? new Map([...was].filter(([f]) => !facts.includes(f)))
                : was,
            );
            setChanged((n) => n + 1);
          } else if (wrote.clash) {
            latest.current = wrote.page;
            setPage(wrote.page);
            setStatus({ kind: "clash" });
          } else fail(wrote.message);
        } catch (e) {
          fail(e instanceof Error ? e.message : String(e));
        }
      };
      queue.current = queue.current.then(write);
    },
    [address],
  );

  const asked = place.screen;
  // At Full, the page's first screen is its outline beside its first row, not one stretched
  // column.
  // A list page keeps its table across the whole width.
  const landing =
    dock === "full" &&
    asked.name === "page" &&
    page?.file &&
    !listsEntries(page) &&
    !isListedEntry(page)
      ? page.rows[0]
      : undefined;
  const row =
    asked.name === "row" && page?.file ? page.rows.find((r) => r.id === asked.row) : landing;
  // Whether the screen is drawn in two: a row beside the page's outline, or a listed entry's form
  // beside its own. Each side then scrolls by itself, so the screen around them must not.
  const split =
    dock === "full" && Boolean(row || (asked.name === "page" && page?.file && isListedEntry(page)));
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
  const find = useCallback(
    (): HTMLElement | null =>
      row
        ? targetOf(row)
        : entry !== undefined
          ? cardOf({ folder: entry, address: `/${entry}` })
          : null,
    [row, entry],
  );
  const target = useMemo(() => find(), [find]);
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
        // Set aside for the site, Escape brings the panel back before it steps or closes.
        if (peeking) {
          toggled.current = true;
          setAside(false);
          return true;
        }
        if (screen.name === "row" && inner) {
          inner.back();
          return true;
        }
        const back = screen.name === "tool" ? toolBack : backOf(screen);
        if (back) go(back);
        return back !== undefined;
      },
      search: () => go({ name: "search" }),
      show: go,
    });
  }, [onKeys, screen, go, toolBack, inner, peeking]);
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
          <EntryScreen folder={entry} typing={typing} onTyping={onTyping} go={go} />
        </>
      );
    if (row) {
      const shown = (
        <>
          {landing && !inner ? null : (
            <Back
              to={inner?.to ?? title}
              onBack={inner ? inner.back : () => go({ name: "page" })}
            />
          )}
          <Heading text={rowHeading(row)} />
          <RowChecks row={row.id} />
          <RowEditor
            // Another row's screen in this one's place starts anew: nothing one row's screen holds
            // (a box left open, words half typed) is carried into the next.
            key={row.id}
            page={page}
            row={row}
            save={save}
            saveBy={save}
            typing={typing}
            onTyping={onTyping}
            go={go}
            inner={setInner}
            again={read}
          />
          {rowToolsOf(row.kind).map(({ id, Part }) => (
            <Part key={id} page={page} row={row} save={save} typing={typing} onTyping={onTyping} />
          ))}
        </>
      );
      // At Full, the page's outline stays beside the row open on it.
      return dock === "full" ? (
        <div className="split">
          <nav className="split-outline" aria-label={WORDS.outline}>
            {landing
              ? listPartsOf().map(({ id, Part }) => (
                  <Part key={id} address={address} page={page} go={go} changed={changed} />
                ))
              : null}
            <PageRows
              page={page}
              cameFrom={undefined}
              go={go}
              save={save}
              saveBy={save}
              open={row.id}
            />
          </nav>
          <div className="split-main">{shown}</div>
        </div>
      ) : (
        shown
      );
    }
    const parts = listPartsOf().map(({ id, Part }) => (
      <Part key={id} address={address} page={page} go={go} changed={changed} />
    ));
    // An entry a list page lists opens on the same entry screen as its row there, then its body.
    if (isListedEntry(page)) {
      const form = (
        <EntryForm
          address={page.address}
          typing={typing}
          onTyping={onTyping}
          go={go}
          heading
          // A row stepped back from, or a screen left, takes the focus in the heading's place.
          takesFocus={cameFrom === undefined && backTo === undefined}
          fallback={<Heading text={title} />}
        />
      );
      const rows = (
        <PageRows page={page} cameFrom={cameFrom} go={go} save={save} saveBy={save} formAbove />
      );
      return dock === "full" ? (
        <div className="split">
          <nav className="split-outline" aria-label={WORDS.outline}>
            {parts}
            {rows}
          </nav>
          <div className="split-main">{form}</div>
        </div>
      ) : (
        <>
          {form}
          {parts}
          {rows}
        </>
      );
    }
    return (
      <>
        {/* A card just moved keeps the focus on its menu, which PageRows puts back. */}
        <Heading
          text={title}
          focus={
            cameFrom === undefined && backTo === undefined && takeMoved(page.address) === undefined
          }
        />
        {parts}
        {/* A list page's open entry, beside its table at Full, picks its typing up after a reload. */}
        <TypingContext value={{ typing, onTyping }}>
          <PageRows page={page} cameFrom={cameFrom} go={go} save={save} saveBy={save} />
        </TypingContext>
      </>
    );
  })();

  const feet = footOf();
  const shown = page?.file ? page : undefined;
  // Where the panel is: the page's section, the page, and the screen open on it.
  const section = sectionOf(address);
  const here = screen.name === "search" ? WORDS.searchLabel : tool ? tool.name : undefined;
  // Each is keyed by what it is, since a section and a screen may share a name.
  const crumbs = [
    ...(section && section !== title ? [{ is: "section", text: section }] : []),
    { is: "page", text: title },
    ...(here ? [{ is: "screen", text: here }] : []),
  ];
  return (
    <DockContext value={dock}>
      <ChangedContext value={changed}>
        <ChecksContext value={failed}>
          {/* Behind a panel that covers the whole window there is no site to draw around. */}
          <Outline target={width >= view && !peeking ? null : target} again={find} />
          {peeking ? (
            <button
              type="button"
              className="panel-back"
              ref={backButton}
              onClick={() => setPanelAside(false)}
            >
              <Icon name="dock" />
              <span>{WORDS.backToPanel}</span>
            </button>
          ) : null}
          <section
            className="panel"
            aria-label={WORDS.name}
            data-dock={dock}
            style={{ width }}
            hidden={peeking}
          >
            <header className="head">
              <p className="crumbs" title={crumbs.map((c) => c.text).join(" / ")}>
                {crumbs.map((c, i) =>
                  i === crumbs.length - 1 ? (
                    <b key={c.is}>{c.text}</b>
                  ) : (
                    <Fragment key={c.is}>
                      <span className="crumb">{c.text}</span>
                      <span className="crumb-sep" aria-hidden="true">
                        /
                      </span>
                    </Fragment>
                  ),
                )}
              </p>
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
                {crowded ? (
                  <button
                    type="button"
                    className="tool"
                    ref={seeButton}
                    aria-label={WORDS.seeSite}
                    title={WORDS.seeSite}
                    onClick={() => setPanelAside(true)}
                  >
                    <Icon name="eye" />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="tool"
                  aria-label={WORDS.width(WORDS.dock[dock])}
                  title={WORDS.widthTip(WORDS.dock[dock], WORDS.dock[nextDock(dock)])}
                  onClick={widen}
                >
                  <Icon
                    name={dock === "panel" ? "dock" : dock === "wide" ? "dock-wide" : "dock-full"}
                  />
                </button>
                <button
                  type="button"
                  className="tool"
                  aria-label={WORDS.close}
                  title={`${WORDS.close} (⌥E)`}
                  onClick={onClose}
                >
                  <Icon name="close" />
                </button>
              </div>
            </header>
            {/* A screen of its own each time, so a new one opens at its top, its Back in view. */}
            <div
              className="screen"
              data-screen={screen.name}
              {...(split && { "data-split": "" })}
              key={`${screen.name}:${screen.name === "row" ? screen.row : ""}:${screen.name === "tool" ? screen.tool : ""}`}
            >
              <UnsavedContext.Provider value={tellUnsaved}>{body}</UnsavedContext.Provider>
            </div>
            <footer className="foot">
              {problem ? (
                <output className="status" data-status="refused">
                  <Icon name="alert" />
                  <span>{WORDS.refused(problem.text)}</span>
                </output>
              ) : lost.size > 0 && (status.kind === "idle" || status.kind === "saved") ? (
                <output className="status" data-status="failed">
                  <Icon name="alert" />
                  <span>{`${WORDS.failed}: ${[...lost.values()].at(-1) as string}`}</span>
                </output>
              ) : unsavedCount > 0 && (status.kind === "idle" || status.kind === "saved") ? (
                <output className="status" data-status="refused">
                  <Icon name="alert" />
                  <span>{WORDS.unsaved(unsavedCount)}</span>
                </output>
              ) : (
                <output className="status" data-status={status.kind}>
                  {status.kind === "saved" || status.kind === "idle" ? <Icon name="check" /> : null}
                  {status.kind === "failed" || status.kind === "clash" ? (
                    <Icon name="alert" />
                  ) : null}
                  <span>{statusWords(status)}</span>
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
      </ChangedContext>
    </DockContext>
  );
};
