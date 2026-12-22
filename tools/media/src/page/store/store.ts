// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's one shared store: the album open, the view, the filter, sort and size, the selection,
 * what is folded, and the changes collected for the one review. Every part of the window reads it
 * with {@link useStore} and changes it through its actions, so the views, the selection panel
 * and the album column always agree. What should outlast a reload (the album, view, folds, size,
 * grouping and the side columns' widths) is kept in the browser's local storage; the collected
 * changes are kept on this computer by the server, not here.
 *
 * @module
 */

import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useSyncExternalStore,
} from "react";
import type { AlbumId, Change } from "../api.ts";

/** The views, in the order keys 1 to 6 pick them; Page lays the album out as its page shows it. */
export const VIEWS = ["gallery", "single", "table", "map", "timeline", "page"] as const;

/** One of the views. */
export type ViewName = (typeof VIEWS)[number];

/** How pictures are grouped in the gallery. */
export type Grouping = "day" | "scene" | "folder" | "none";

/** What the middle shows of the album's pictures. */
export interface Filter {
  /** Words to find, each in any of a picture's names, words, tags or places. */
  readonly words: string;
  /**
   * The values picked in each facet of the filter, by facet (such as `state`): a picture needs any
   * one value of a facet, and every facet with a value picked. None picked shows everything.
   */
  readonly values: Readonly<Record<string, readonly string[]>>;
  /** Tags every picture shown has, each its full path such as `what|Animals|Penguin`. */
  readonly tags: readonly string[];
  /** Only these pictures, by id: a heading's or a warning's pick. Empty for no such limit. */
  readonly only: readonly string[];
}

/** How the pictures are ordered. */
export interface Sort {
  readonly by: "taken" | "name";
  readonly desc: boolean;
}

/** A change waiting for the one review: its shape is shared, in the album types. */
export type { Change } from "../api.ts";

/** The side columns' widths in pixels, as dragged. */
export interface Widths {
  readonly left: number;
  readonly right: number;
}

/** How wide each side column can be dragged, in pixels. */
export const WIDTHS = {
  left: { min: 224, max: 448, first: 272 },
  right: { min: 256, max: 512, first: 336 },
} as const;

/** The least room the middle keeps between the side columns, in pixels. */
export const MIDDLE_MIN = 480;

/** How wide each side column is folded: the album's rail, the details' edge. */
const FOLDED = { left: 56, right: 32 } as const;

/** Which side columns are open. */
export type Open = Readonly<Record<keyof Widths, boolean>>;

/**
 * How wide one side column can be in a window this wide: its own limit, or less so the middle
 * keeps {@link MIDDLE_MIN} beside the other column as it is; never under its own least.
 */
export const roomFor = (side: keyof Widths, widths: Widths, view: number, open: Open): number => {
  const other = side === "left" ? "right" : "left";
  const taken = open[other] ? widths[other] : FOLDED[other];
  return Math.max(WIDTHS[side].min, Math.min(WIDTHS[side].max, view - MIDDLE_MIN - taken));
};

/**
 * The widths the side columns take in a window this wide: as dragged, narrowed when the middle
 * would have less than {@link MIDDLE_MIN}, the details first and then the album. What was dragged
 * is kept, so a wider window gives it back.
 */
export const fitWidths = (widths: Widths, view: number, open: Open): Widths => {
  const right = Math.min(widths.right, roomFor("right", widths, view, open));
  const left = Math.min(widths.left, roomFor("left", { ...widths, right }, view, open));
  return { left, right };
};

/** The store's state. */
export interface State {
  /** The album open; none before the first is picked. */
  readonly album?: AlbumId;
  readonly view: ViewName;
  readonly filter: Filter;
  readonly sort: Sort;
  /** The gallery's tile height in pixels. */
  readonly size: number;
  readonly grouping: Grouping;
  /** The pictures picked, by id. */
  readonly selected: ReadonlySet<string>;
  /** The picture the keyboard is on. */
  readonly focus?: string;
  /** What Shift ranges from: the last picture picked on its own. */
  readonly anchor?: string;
  /** Each fold that is closed, by its key (open is the default). */
  readonly folded: Readonly<Record<string, boolean>>;
  readonly widths: Widths;
  readonly changes: readonly Change[];
}

/** No filter. */
export const NO_FILTER: Filter = {
  words: "",
  values: {},
  tags: [],
  only: [],
};

/** The state of a first launch. */
export const FIRST: State = {
  view: "gallery",
  filter: NO_FILTER,
  sort: { by: "taken", desc: false },
  size: 180,
  grouping: "day",
  selected: new Set(),
  folded: {},
  widths: { left: WIDTHS.left.first, right: WIDTHS.right.first },
  changes: [],
};

/** How a click picks: this one alone, toggled in or out, a range from the anchor, or added. */
export type PickHow = "one" | "toggle" | "range" | "add";

/** The key the kept state lives under in local storage. */
export const KEPT = "media-app";

/** What is kept between launches. */
const keptOf = (s: State) => ({
  ...(s.album === undefined ? {} : { album: s.album }),
  view: s.view,
  size: s.size,
  grouping: s.grouping,
  folded: s.folded,
  widths: s.widths,
});

/** A tile height the gallery can show. */
const clamp = (size: number): number => Math.max(80, Math.min(480, Math.round(size)));

/** A side column's width it can be dragged to. */
const widthOf = (side: keyof Widths, width: unknown): number =>
  typeof width === "number" && Number.isFinite(width)
    ? Math.max(WIDTHS[side].min, Math.min(WIDTHS[side].max, Math.round(width)))
    : WIDTHS[side].first;

/** Whether anything kept differs between two states. */
const keptChanged = (a: State, b: State): boolean =>
  a.album !== b.album ||
  a.view !== b.view ||
  a.size !== b.size ||
  a.grouping !== b.grouping ||
  a.folded !== b.folded ||
  a.widths !== b.widths;

/** The state a launch starts from: the first one, with what was kept. */
const startOf = (kept: Storage | null): State => {
  try {
    const got = JSON.parse(kept?.getItem(KEPT) ?? "{}") as Partial<ReturnType<typeof keptOf>>;
    return {
      ...FIRST,
      ...(typeof got.album === "string" ? { album: got.album } : {}),
      ...(VIEWS.includes(got.view as ViewName) ? { view: got.view as ViewName } : {}),
      ...(typeof got.size === "number" ? { size: clamp(got.size) } : {}),
      ...(got.grouping === "scene" || got.grouping === "folder" || got.grouping === "none"
        ? { grouping: got.grouping }
        : {}),
      ...(got.folded && typeof got.folded === "object" ? { folded: got.folded } : {}),
      ...(got.widths && typeof got.widths === "object"
        ? {
            widths: {
              left: widthOf("left", got.widths.left),
              right: widthOf("right", got.widths.right),
            },
          }
        : {}),
    };
  } catch {
    return FIRST;
  }
};

/** The store: its state, who listens, and every way to change it; `kept` null keeps nothing. */
export const createStore = (kept: Storage | null = globalThis.localStorage) => {
  let state = startOf(kept);
  const listeners = new Set<() => void>();
  const set = (next: Partial<State>): void => {
    const was = state;
    state = { ...state, ...next };
    // Only what is kept is written, and only when it changed: a click that picks writes nothing.
    if (keptChanged(was, state))
      try {
        kept?.setItem(KEPT, JSON.stringify(keptOf(state)));
      } catch {
        // Storage full or refused: the window works on; this launch's state isn't kept.
      }
    for (const l of listeners) l();
  };
  const actions = {
    /** Opens an album: its own selection and filter start empty. */
    openAlbum: (album: AlbumId): void => {
      if (album === state.album) return;
      const { focus: _f, anchor: _a, ...rest } = state;
      state = rest;
      set({ album, selected: new Set(), filter: NO_FILTER });
    },
    /** Closes the album, when it is the one open: one deleted, say. */
    closeAlbum: (album: AlbumId): void => {
      if (album !== state.album) return;
      const { album: _a, focus: _f, anchor: _n, ...rest } = state;
      state = rest;
      set({ selected: new Set(), filter: NO_FILTER });
    },
    setView: (view: ViewName): void => set({ view }),
    /** Changes some of the filter, keeping the rest. */
    setFilter: (patch: Partial<Filter>): void => set({ filter: { ...state.filter, ...patch } }),
    /** Picks a value of a facet of the filter, or takes it out when picked. */
    toggleValue: (facet: string, value: string): void => {
      const was = state.filter.values[facet] ?? [];
      const now = was.includes(value) ? was.filter((v) => v !== value) : [...was, value];
      const { [facet]: _was, ...rest } = state.filter.values;
      set({ filter: { ...state.filter, values: now.length ? { ...rest, [facet]: now } : rest } });
    },
    clearFilter: (): void => set({ filter: NO_FILTER }),
    setSort: (sort: Sort): void => set({ sort }),
    setSize: (size: number): void => set({ size: clamp(size) }),
    setGrouping: (grouping: Grouping): void => set({ grouping }),
    /** Sets a side column's width, kept between its least and most. */
    setWidth: (side: keyof Widths, width: number): void =>
      set({ widths: { ...state.widths, [side]: widthOf(side, width) } }),
    /**
     * Picks a picture as a click does.
     *
     * @param order The pictures in the order shown, for a range.
     */
    pick: (id: string, how: PickHow = "one", order: readonly string[] = []): void => {
      if (how === "one") return set({ selected: new Set([id]), focus: id, anchor: id });
      if (how === "range") {
        const from = order.indexOf(state.anchor ?? id);
        const to = order.indexOf(id);
        const span =
          from === -1 || to === -1 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
        return set({ selected: new Set([...state.selected, ...span]), focus: id });
      }
      const selected = new Set(state.selected);
      if (how === "toggle" && selected.has(id)) selected.delete(id);
      else selected.add(id);
      return set({ selected, focus: id, anchor: id });
    },
    /** Picks these pictures and nothing else, as a heading's select all or a dragged box does. */
    select: (ids: Iterable<string>, add = false): void =>
      set({ selected: new Set([...(add ? state.selected : []), ...ids]) }),
    clear: (): void => set({ selected: new Set() }),
    /** Moves the keyboard's place, without picking. */
    focus: (id: string | undefined): void => {
      if (id === undefined) {
        const { focus: _f, ...rest } = state;
        state = rest;
        set({});
      } else set({ focus: id });
    },
    /** Folds or unfolds one part; with no `open`, flips it. */
    fold: (key: string, open?: boolean): void => {
      const closed = open === undefined ? !state.folded[key] : !open;
      const { [key]: _was, ...rest } = state.folded;
      set({ folded: closed ? { ...rest, [key]: true } : rest });
    },
    /** Adds a change, or makes one again: last either way, as the newest. */
    addChange: (change: Change): void =>
      set({ changes: [...state.changes.filter((c) => c.id !== change.id), change] }),
    /**
     * Adds a change a tool made in the open album, named with it: Save all edits fetches each
     * album its changes name, and one naming none would be left out of it.
     */
    collectChange: (change: Change): void => {
      const album = change.album ?? state.album;
      const named = album === undefined ? change : { ...change, album };
      set({ changes: [...state.changes.filter((c) => c.id !== change.id), named] });
    },
    /**
     * Puts a change where the one with its id is, or last when there is none: for a change made
     * smaller (a picture taken out), which must stay before the changes made after it.
     */
    replaceChange: (change: Change): void => {
      const at = state.changes.findIndex((c) => c.id === change.id);
      if (at === -1) set({ changes: [...state.changes, change] });
      else set({ changes: state.changes.with(at, change) });
    },
    dropChange: (id: string): void => set({ changes: state.changes.filter((c) => c.id !== id) }),
    clearChanges: (): void => set({ changes: [] }),
  };
  return {
    get: (): State => state,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ...actions,
  };
};

/** The store. */
export type Store = ReturnType<typeof createStore>;

const Context = createContext<Store | undefined>(undefined);

/** Gives the parts beneath it a store: the page's one, or a test's own. */
export const StoreProvider = (props: { readonly store: Store; readonly children?: ReactNode }) =>
  createElement(Context.Provider, { value: props.store }, props.children);

/**
 * The store, and a part of its state that re-renders the caller when it changes.
 *
 * @throws Outside a {@link StoreProvider}.
 */
export const useStore = <T>(pick: (state: State) => T): [T, Store] => {
  const store = useContext(Context);
  if (!store) throw new Error("useStore needs a StoreProvider above it");
  const value = useSyncExternalStore(store.subscribe, () => pick(store.get()));
  return [value, store];
};

/** Whether a fold is open (every fold is, until closed). */
export const useFold = (key: string): [boolean, (open?: boolean) => void] => {
  const [closed, store] = useStore((s) => s.folded[key] === true);
  return [!closed, (open?: boolean) => store.fold(key, open)];
};
