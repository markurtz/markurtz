// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace: a page's pictures in three stages, each showing only what it can change.
 *
 * - Choose: every picture of the attached folders and the site, in a Grid or a List, with its
 *   stars, camera, day, tags and where it lives; tick what goes on the site. Only ticked pictures
 *   go up: the album keeps the ticked list, and everything that comes from it (web copies,
 *   sections, covers, the site's record) is made from it again as needed. Folders attaches and
 *   detaches folders. Web copies are made in the background as a tick changes.
 * - Fill in: the ticked pictures alone, by what they need; words, tags, places and times in the
 *   List (a table past the Panel width) or the Time and place view.
 * - Check: read only: what goes up, what is blocked, what leaves the site, and the edits waiting
 *   for the originals; Save originals only and Discard edits. Publish is the panel's, in its foot.
 *
 * A stage's views share one selection, made by row (a click, ⇧ for a run, ⌘ for one more), which
 * brings up the bulk bar, pinned to the foot of the panel. Nothing is ordered by hand: the order
 * is the sort's, inside the group. One picture opens by the panel's width: a screen of its own at
 * Panel, in place at Wide, in the drawer at Full.
 *
 * Words and tags belong to the picture's own files, the photographer's originals, so an edit to
 * them waits for Publish: the edits are kept on this machine (and survive the site's reloads). A
 * cover is the page's, so it is written into page.yaml at once.
 *
 * @module
 */

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Change, Picture } from "../../app/albums/types.ts";
import { useDock } from "./kit/dock.ts";
import { Add as AddLink, BackTo } from "./kit/parts.tsx";
import type { EditorProps } from "./registry.ts";
import { ShiftTime, SetPlace, spotsOf } from "./places/actions.tsx";
import { usePlaceBack } from "./places/back.ts";
import { useGuesses } from "./places/guesses.ts";
import { TimeView } from "./places/TimeView.tsx";
import {
  albumOf,
  type CloudRef,
  dropWaiting,
  type FileEdit,
  GALLERIES,
  type Held,
  heldOfWaiting,
  keep,
  media,
  tickPictures,
  useAlbumKept,
  usePictures,
  useWaiting,
  type View,
  waitingFor,
  withHeld,
} from "./pictures/model.ts";
import { Add } from "./pictures/Add.tsx";
import { ChooseBarView, FillBar, Stages } from "./pictures/Bar.tsx";
import { Bulk } from "./pictures/Bulk.tsx";
import { Check } from "./pictures/Check.tsx";
import { ChooseView } from "./pictures/Grid.tsx";
import { EDITORS, EditorsProvider } from "./pictures/editors.tsx";
import { List } from "./pictures/List.tsx";
import { TAGS_SCREEN, TagsProvider, useTagsFrom } from "./pictures/Tags.tsx";
import { One } from "./pictures/One.tsx";
import { type BulkTool, type Item, useCalls, type ViewProps } from "./pictures/parts.tsx";
import { type How, picked } from "./pictures/select.ts";
import { sectionNamesOf, sectionOfPicture } from "./structure/sections.ts";
import {
  allTagsOf,
  type BarState,
  barOf,
  camerasOf,
  FIRST_BAR,
  type Guess,
  groupsOf,
  needsOf,
  needsPlace,
  passes,
  type PictureState,
  stateOf,
  wordsOf,
} from "./pictures/shape.ts";
import {
  type ChooseBar,
  chooseFiltered,
  countsOf,
  FIRST_CHOOSE,
  folderOf,
  passesChoose,
  type Stage,
  stageOf,
} from "./pictures/stages.ts";
import { dropRow, keepRow, keptRow } from "./pictures/screen.ts";
import { Send } from "./pictures/Send.tsx";
import { useBackgroundCopies } from "./pictures/copies.ts";
import { WORKSPACE_WORDS as W } from "./pictures/words.ts";
import { TIME_WORDS } from "./words.ts";
import { coversOf, coversKept } from "./structure/TopScreen.tsx";

/** The album a page is, as the live view names it. */
export { albumOf } from "./pictures/model.ts";

/** What the workspace is given: whose pictures, and what their page does with a cover. */
export interface WorkspaceProps {
  /** The album, as the media routes name it: a page path, or `studio/clients/<name>`. */
  readonly album: string;
  /** The version of the page's files: the pictures are read again as it changes. */
  readonly stamp: string;
  /** The page's covers, by file number, first first. */
  readonly covers: readonly number[];
  /** Sets the page's covers; none for a client gallery, whose cover is in gallery.yaml. */
  readonly onCover?: (covers: number[]) => void;
  /** A client gallery's: its last stage is Send, straight to the client bucket. */
  readonly send?: boolean;
  /**
   * Tells the panel a screen of the workspace's own is open, so its Back steps back to the views.
   * With none, each such screen has its own Back.
   */
  readonly inner?: EditorProps["inner"];
  /** Shows some of the page's pictures only: a section's. Every count is of these. */
  readonly only?: (p: Picture) => boolean;
  /** Only Fill in's views: no stages, for a section's screen. */
  readonly bare?: boolean;
  /** The view to start in, the first time. */
  readonly view?: BarState["view"];
  /** The section each picture lands in, for Group by section and Used in. */
  readonly sectionOf?: (p: Picture) => string;
  /** The page's sections in order, for Group by section. */
  readonly sections?: readonly string[];
  /** The page's address, for where the site uses each picture; none for a client gallery. */
  readonly address?: string;
  /** Told once a tick or untick is kept: the page's own count of its pictures is read again. */
  readonly onTicked?: () => void;
  /** Opens Settings' Tags, where a tag is renamed for every picture. */
  readonly onTagsScreen?: () => void;
}

/** The Pictures row's editor. */
export const Pictures = ({ page, row, save, inner, again, go }: EditorProps) => (
  <PictureWorkspace
    {...(inner ? { inner } : {})}
    {...(again ? { onTicked: again } : {})}
    {...(go ? { onTagsScreen: () => go({ name: "tool", tool: TAGS_SCREEN }) } : {})}
    album={albumOf(page.folder)}
    {...(page.address ? { address: page.address } : {})}
    // Group by section: the section each picture lands in, as the page's body has them.
    sectionOf={sectionOfPicture(page)}
    sections={sectionNamesOf(page)}
    stamp={page.stamp}
    covers={row.covers ?? []}
    // The last cover taken off takes the list off: a page's covers, when it has any, are one or
    // more. A cover not sent yet, which the workspace doesn't list, stays a cover.
    onCover={(numbers) => {
      const next = coversKept(coversOf(page.doc ?? {}), numbers);
      save([next.length ? { path: ["covers"], value: next } : { path: ["covers"] }]);
    }}
  />
);

/** A picture's state while its tick is on its way: as it will be once the list is written. */
const tickedState = (
  p: Picture,
  s: PictureState,
  on: boolean,
  placed: boolean,
  wantsAlt: boolean,
): PictureState => {
  const { offWhy: _o, sync: _s, syncWhy: _w, leaving: _l, ...rest } = s;
  if (!on)
    return {
      ...rest,
      on,
      needs: [],
      offWhy: p.cloud ? W.offWhy.leaving : W.offWhy.unticked,
      ...(p.cloud ? { leaving: true as const } : {}),
    };
  const needs = needsOf(p, placed, wantsAlt);
  return {
    ...rest,
    on,
    needs,
    sync: needs.length ? "blocked" : p.cloud ? "changed" : "new",
    ...(needs.length ? { syncWhy: W.needsWords(needs.map((x) => W.need[x])) } : {}),
  };
};

/** Ticks on their way, against the read of the album they were made on. */
interface Ticking {
  readonly of: unknown;
  readonly ticks: ReadonlyMap<string, boolean>;
}
const NO_TICKS: ReadonlyMap<string, boolean> = new Map();

/** Each picture's item with the state it was made for: the same item while neither changes. */
const ITEMS = new WeakMap<Picture, { readonly key: string; readonly item: Item }>();

/**
 * The pictures as the views take them, each made again only when its picture or its state
 * changes, so a tick or an edit draws again only the rows it touches.
 */
const useItems = (pictures: readonly Picture[], judge: (p: Picture) => PictureState): Item[] =>
  useMemo(
    () =>
      pictures.map((picture) => {
        const state = judge(picture);
        const key = JSON.stringify(state);
        const was = ITEMS.get(picture);
        if (was?.key === key) return was.item;
        const item = { picture, state };
        ITEMS.set(picture, { key, item });
        return item;
      }),
    [pictures, judge],
  );

/** A page's pictures, or a client gallery's: the stages, the views, and one picture. */
export const PictureWorkspace = ({
  album,
  stamp,
  covers,
  onCover,
  send = false,
  inner,
  only,
  bare = false,
  view: firstView,
  sectionOf,
  sections,
  address,
  onTicked,
  onTagsScreen,
}: WorkspaceProps) => {
  const dock = useDock();
  const { media: got, error, again } = usePictures(album, stamp);
  const kept = useAlbumKept(album);
  // A client gallery's photos go without alt text: none is asked for there.
  const wantsAlt = !album.startsWith(GALLERIES);
  const placed = wantsAlt && needsPlace(album);
  const { view, said, held } = kept;
  const stage: Stage = bare ? "fill" : stageOf(kept.stage);
  // A section's list keeps its own bar, apart from the page's: the List view by time and day.
  const [bareBar, setBareBar] = useState<BarState>({ ...FIRST_BAR, view: firstView ?? "list" });
  const bar = bare
    ? bareBar
    : (barOf(kept.bar) ?? (firstView ? { ...FIRST_BAR, view: firstView } : FIRST_BAR));
  const chooseBar: ChooseBar = kept.choose ?? FIRST_CHOOSE;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string>(undefined);
  const [tool, setTool] = useState<BulkTool>();
  /**
   * Ticks on their way to the album's list, by picture, against the read of the album they were
   * made on: shown at once, and the album's own once it is read again.
   */
  const [tickingOn, setTicking] = useState<Ticking>({ of: undefined, ticks: new Map() });
  const ticking = tickingOn.of === got ? tickingOn.ticks : NO_TICKS;
  /** Edits made on the site whose pictures' folders aren't here: they wait on. */
  const [away, setAway] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // A place set from a row, a day or the bulk bar hands the focus back there once the page is drawn again.
  usePlaceBack(root);
  /** Where the focus goes once the views show again: what was opened from them. */
  const backTo = useRef<string>(undefined);
  const copies = useBackgroundCopies(album, !send, kept.held);
  const staged = useWaiting(album, got, !send);

  const pictures = useMemo(
    () => (got?.pictures ?? []).filter((p) => !only || only(p)).map((p) => withHeld(p, held)),
    [got, held, only],
  );
  const judge = useCallback(
    (p: Picture): PictureState => {
      const s = stateOf(p, { album, placed, wantsAlt, waiting: staged });
      const on = ticking.get(p.id);
      return on === undefined ? s : tickedState(p, s, on, placed, wantsAlt);
    },
    [album, placed, wantsAlt, ticking, staged],
  );
  const items = useItems(pictures, judge);
  const tagsFrom = useTagsFrom(pictures, onTagsScreen);
  // Fill in has the ticked pictures, a client gallery's too: only those are sent.
  const fillItems = useMemo(() => items.filter((x) => x.state.on), [items]);
  const fillPictures = useMemo(() => fillItems.map((x) => x.picture), [fillItems]);
  const { guesses, unread: historyUnread } = useGuesses(fillPictures);
  const counts = useMemo(() => countsOf(items, guesses), [items, guesses]);

  const shownItems =
    stage === "choose"
      ? items.filter((x) => passesChoose(x, chooseBar))
      : fillItems.filter((x) => passes(x, bar.shown, guesses));
  const groups =
    stage === "choose"
      ? chooseBar.sort === "rating"
        ? groupsOf(shownItems, "none", "rating")
        : groupsOf(shownItems, "day", "time")
      : groupsOf(
          shownItems,
          bar.view === "time" ? "none" : bar.group === "section" && !sectionOf ? "day" : bar.group,
          bar.sort,
          sectionOf,
          sections,
        );
  const order = groups.flatMap((g) => g.items.map((x) => x.picture.id));

  // Edits made on the site while a folder was away: each whose picture is here now waits for
  // Publish, which writes it into the files; the rest go on waiting.
  useEffect(() => {
    if (!got) return undefined;
    let live = true;
    media<Change[]>(`/cloud-edit/waiting?${new URLSearchParams({ album })}`, undefined)
      .then((waiting) => {
        if (!live) return undefined;
        setAway(waiting.filter((c) => !waitingFor(c, got.pictures)).length);
        const here = waiting.flatMap((c) => {
          const p = waitingFor(c, got.pictures);
          return p ? [heldOfWaiting(c, p)] : [];
        });
        keep(album, (k) => {
          const fresh = here.filter((h) => !k.held.some((x) => x.waiting === h.waiting));
          return fresh.length ? { ...k, held: [...k.held, ...fresh] } : k;
        });
        return undefined;
      })
      // A waiting list that can't be read leaves the edits where they are: they wait on.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [album, got]);

  const say = useCallback(
    (words: string | undefined) => keep(album, (k) => ({ ...k, said: words })),
    [album],
  );
  // What the workspace said last is said once: it clears a while after, so it is never read again
  // as news.
  useEffect(() => {
    if (!said) return undefined;
    const t = setTimeout(() => say(undefined), SAID_FOR);
    return () => clearTimeout(t);
  }, [said, say]);
  const go = useCallback(
    (next: View, from?: string): void => {
      // Back to the views, the focus goes back to what was open: its page of the view draws for it.
      keep(album, (k) => {
        const to =
          next.name === "work"
            ? (from ?? (k.view?.name === "one" ? k.view.id : undefined))
            : undefined;
        backTo.current = to;
        return { ...k, view: next, back: to };
      });
    },
    [album],
  );
  const setBar = (next: BarState): void =>
    bare ? setBareBar(next) : keep(album, (k) => ({ ...k, bar: next, fromCheck: false }));
  const setChoose = (next: ChooseBar): void => keep(album, (k) => ({ ...k, choose: next }));
  const setStage = (
    next: Stage,
    fill?: { readonly from: "check"; readonly open?: string },
  ): void => {
    setSelected(new Set());
    setTool(undefined);
    keep(album, (k) => {
      const fb = barOf(k.bar) ?? FIRST_BAR;
      const { fill: _f, ...rest } = fb.shown;
      // A filter set from Check clears as Fill in is left.
      const cleared = k.fromCheck && next !== "fill" ? { ...fb, shown: rest } : fb;
      return {
        ...k,
        stage: next,
        said: undefined,
        ...(fill
          ? {
              bar: { ...fb, view: "list" as const, shown: { ...rest, fill: "needs" as const } },
              fromCheck: true,
              ...(fill.open ? { open: fill.open } : {}),
            }
          : { bar: cleared, fromCheck: Boolean(k.fromCheck) && next === "fill" }),
        ...(fill?.open && dock === "panel" ? { view: { name: "one", id: fill.open } } : {}),
      };
    });
  };
  const setOpen = (id: string | undefined): void => keep(album, (k) => ({ ...k, open: id }));

  // On a screen of its own, the panel's Back steps back to the views, which take the focus again
  // where they were.
  const from = view.name === "one" ? view.id : view.name;
  /** A screen the Check stage opens (Save originals): the panel's Back steps back from it. */
  const [sub, setSub] = useState<{ readonly to: string; readonly back: () => void }>();
  useEffect(() => {
    inner?.(
      sub ??
        (from === "work" ? undefined : { to: W.workspace, back: () => go({ name: "work" }, from) }),
    );
  }, [from, inner, go, sub]);
  useEffect(() => () => inner?.(undefined), [inner]);
  useEffect(() => {
    const to = backTo.current;
    if (view.name !== "work" || !to) return;
    backTo.current = undefined;
    // Folders is the Choose stage's own button: back from the folders, the focus is on it. A
    // picture's row may draw a frame or two later, as its page comes back.
    let tries = 20;
    let frame = 0;
    const find = (): void => {
      const at =
        root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(to)}"]`) ??
        (to === "add" ? root.current?.querySelector<HTMLElement>(".pw-choose button") : null);
      if (at) {
        (at.closest<HTMLElement>("[data-row]") ?? at).focus();
      } else if ((tries -= 1) > 0) frame = requestAnimationFrame(find);
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- on each return to the views
  }, [view.name]);
  // The row with the focus as the site's page goes takes it again once the pictures are back.
  useEffect(() => {
    const keepIt = (): void => keepRow(album, root.current);
    globalThis.addEventListener("pagehide", keepIt);
    return () => globalThis.removeEventListener("pagehide", keepIt);
  }, [album]);
  const read = got !== undefined;
  useEffect(() => {
    const id = read ? keptRow(album) : undefined;
    if (!id) return undefined;
    // Its row may draw a frame or two after the pictures are read.
    let tries = 30;
    let frame = 0;
    const find = (): void => {
      const row = root.current
        ?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(id)}"]`)
        ?.closest<HTMLElement>("[data-row]");
      if (row) {
        dropRow();
        row.focus();
      } else if ((tries -= 1) > 0) frame = requestAnimationFrame(find);
      else dropRow();
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [album, read]);
  // Escape clears the selection first, before it steps back.
  const anySelected = selected.size > 0;
  useEffect(() => {
    const at = root.current;
    if (!at || !anySelected) return undefined;
    const key = (e: KeyboardEvent): void => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        (e.target as HTMLElement).closest("input, textarea, select")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      setSelected(new Set());
      setTool(undefined);
    };
    at.addEventListener("keydown", key);
    return () => at.removeEventListener("keydown", key);
  }, [anySelected]);
  // A picture gone since it was opened: back to the views.
  useEffect(() => {
    if (got && view.name === "one" && !got.pictures.some((p) => p.id === view.id))
      go({ name: "work" });
  }, [got, view, go]);
  // A picture's own screen is the Panel's: wider, it opens in place or in the drawer instead.
  useEffect(() => {
    if (view.name === "one" && dock !== "panel" && stage === "fill" && bar.view === "list") {
      keep(album, (k) => ({ ...k, view: { name: "work" }, open: view.id }));
    }
  }, [album, dock, view, bar.view, stage]);

  const byId = useMemo(() => new Map(pictures.map((p) => [p.id, p])), [pictures]);
  const filesOf = (ids: Iterable<string>): string[] =>
    [...ids].flatMap((id) => byId.get(id)?.stack?.files.map((f) => f.file) ?? []);
  /** The site's copies of the pictures with no files here. */
  const cloudOf = (ids: Iterable<string>): CloudRef[] =>
    [...ids].flatMap((id) => {
      const p = byId.get(id);
      return p && !p.stack && p.cloud ? [p.cloud.ref] : [];
    });
  /** Keeps an edit of pictures' files for Publish: nothing is written yet. */
  const onEdit =
    (ids: readonly string[]) =>
    (title: string, edit: Omit<FileEdit, "files">): void => {
      const files = filesOf(ids);
      const cloud = cloudOf(ids);
      if (!files.length && !cloud.length) return;
      keep(album, (k) => ({
        ...k,
        said: W.heldEdit(title),
        held: [...k.held, { title, edit: { ...edit, files, ...(cloud.length ? { cloud } : {}) } }],
      }));
    };
  const onHold = useCallback(
    (edits: readonly Held[], words: string): void =>
      keep(album, (k) => ({ ...k, held: [...k.held, ...edits], said: words })),
    [album],
  );
  const onAccept = (guess: Guess): void => {
    if (guess.accept?.length) onHold(guess.accept, W.heldEdit(guess.text));
  };
  const stampOf = (): string =>
    (got as { readonly ticked?: { readonly stamp: string } } | undefined)?.ticked?.stamp ?? "";
  const onTick = (ids: readonly string[], on: boolean): void => {
    const states = new Map(items.map((x) => [x.picture.id, x.state]));
    const can = ids.filter((id) => states.get(id)?.canTick && states.get(id)?.on !== on);
    const these = can.flatMap((id) => byId.get(id) ?? []);
    if (!these.length) return;
    setTicking((t) => ({
      of: got,
      ticks: new Map([...(t.of === got ? t.ticks : []), ...can.map((id) => [id, on] as const)]),
    }));
    void tickPictures(album, stampOf(), these, on)
      .then(() => {
        say(on ? W.ticked(can.length) : W.unticked(can.length));
        copies.again();
        again();
        onTicked?.();
        return undefined;
      })
      .catch((e: unknown) => {
        setTicking((t) => ({
          ...t,
          ticks: new Map([...t.ticks].filter(([id]) => !can.includes(id))),
        }));
        say((e as Error).message);
      });
  };
  const onStep = (id: string) => {
    const at = order.indexOf(id);
    return at < 0
      ? undefined
      : (by: -1 | 1) => {
          const next = order[at + by];
          if (!next) return;
          if (view.name === "one") go({ name: "one", id: next });
          else setOpen(next);
        };
  };
  const onCoverSaid = onCover && ((next: number[]) => onCover(next));
  const oneOf = (id: string, mode: "screen" | "inline" | "drawer"): ReactNode => {
    const item = items.find((x) => x.picture.id === id);
    if (!item) return null;
    return (
      <One
        key={id}
        item={item}
        mode={mode}
        look={stage === "choose"}
        guesses={guesses}
        covers={covers}
        onCover={onCoverSaid}
        onEdit={onEdit([id])}
        onTick={(on) => onTick([id], on)}
        onAccept={onAccept}
        onStep={onStep(id)}
        ends={{ first: order[0] === id, last: order.at(-1) === id }}
        onClose={() => {
          if (mode === "screen") go({ name: "work" }, id);
          else {
            setOpen(undefined);
            const at = root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(id)}"]`);
            (at?.closest<HTMLElement>("[data-row]") ?? at)?.focus();
          }
        }}
        usedIn={sectionOf?.(item.picture)}
        page={address === undefined ? undefined : { address, stamp }}
        wantsAlt={wantsAlt}
        ticks={stage === "choose"}
        editors={EDITORS}
      />
    );
  };
  const calls = useCalls({
    onPick: (id: string, how: How) => {
      // The last one picked as it is now: read when the selection is worked out, it would
      // already be this one.
      const before = last.current;
      setSelected((s) => picked(s, id, order, how, before));
      last.current = id;
    },
    onSelectAll: (ids, on) =>
      setSelected((s) => {
        const next = new Set(s);
        for (const id of ids)
          if (on) next.add(id);
          else next.delete(id);
        return next;
      }),
    onOpen: (id) => {
      if (!id) setOpen(undefined);
      else if (dock === "panel" || stage === "choose" || (dock === "wide" && bar.view !== "list"))
        go({ name: "one", id }, id);
      else setOpen(id);
    },
    onTick,
    onEdit,
    onAccept,
    onGroupTool: (group, t) => {
      setSelected(new Set(group));
      setTool(t);
    },
  });
  // The album's pictures, for the place picker: the places it uses, and the pins around.
  const around = useMemo(() => spotsOf(pictures), [pictures]);
  const editorsFrom = useMemo(
    () => ({ picture: (id: string) => byId.get(id), onHold, guesses, around }),
    [byId, guesses, onHold, around],
  );

  if (error) return <p role="alert">{W.unread(error)}</p>;
  if (!got) return <p className="quiet">{W.reading}</p>;

  const saidLine = (
    <output className="pw-said" aria-live="polite">
      {said ?? ""}
    </output>
  );

  // A screen of the workspace's own.
  if (
    view.name === "add" ||
    (view.name === "one" && (dock === "panel" || stage === "choose" || bar.view !== "list"))
  )
    return (
      <EditorsProvider value={editorsFrom}>
        <TagsProvider value={tagsFrom}>
          <div ref={root} className="pw-root" data-dock={dock}>
            {inner ? null : <BackTo to={W.workspace} onBack={() => go({ name: "work" }, from)} />}
            {view.name === "add" ? (
              <Add
                album={album}
                onBack={() => go({ name: "work" }, "add")}
                onDone={(words) => {
                  say(words);
                  copies.again();
                  again();
                }}
              />
            ) : (
              oneOf(view.id, "screen")
            )}
            {saidLine}
          </div>
        </TagsProvider>
      </EditorsProvider>
    );

  const ids = [...selected].filter((id) => byId.has(id));
  const selectedPictures = ids.flatMap((id) => byId.get(id) ?? []);
  const viewProps: ViewProps = {
    groups,
    covers,
    selected,
    open: dock === "panel" ? undefined : kept.open,
    back: kept.back,
    guesses,
    calls,
    one: (id) => oneOf(id, "inline"),
    wantsAlt,
    ticks: true,
    // A day's group says the date; without one (Fill in grouped another way, Choose by rating)
    // each line says its own.
    dated: stage === "fill" ? bar.group !== "day" : chooseBar.sort === "rating",
    drawer: false,
  };
  const drawer =
    stage === "fill" &&
    dock === "full" &&
    kept.open !== undefined &&
    fillItems.some((x) => x.picture.id === kept.open);
  const skippedFiles = (got as { readonly skipped?: { readonly count: number } }).skipped?.count;

  // What narrows the view, put back to everything: the view and its order stay.
  const narrowed =
    stage === "choose"
      ? chooseFiltered(chooseBar)
      : Boolean(bar.shown.fill || bar.shown.search) && fillItems.length > 0;
  const clearFilters = (): void =>
    stage === "choose"
      ? setChoose({ view: chooseBar.view, sort: chooseBar.sort, pick: "all" })
      : setBar({ ...bar, shown: {} });
  const empty = (
    <p className="pw-quiet">
      {!items.length
        ? only
          ? W.noneHere
          : W.none
        : stage === "choose" || fillItems.length
          ? W.noneShown
          : W.noneTicked}{" "}
      {items.length && narrowed ? (
        <button type="button" className="action" onClick={clearFilters}>
          {W.clearFilters}
        </button>
      ) : null}
    </p>
  );

  const views =
    stage === "choose" ? (
      <>
        <ChooseBarView
          bar={chooseBar}
          onBar={setChoose}
          counts={counts}
          cameras={camerasOf(pictures)}
          tags={allTagsOf(pictures)}
          folders={[...new Set(pictures.flatMap((p) => folderOf(p) ?? []))].toSorted()}
        />
        {got.offline.length ? <p className="pw-quiet">{W.offline(got.offline)}</p> : null}
        {skippedFiles ? <p className="pw-quiet">{W.notShown(skippedFiles)}</p> : null}
        {got.ticked.restarted ? <p role="alert">{W.restarted}</p> : null}
        {shownItems.length ? (
          <ChooseView list={chooseBar.view === "list"} props={viewProps} />
        ) : (
          empty
        )}
      </>
    ) : (
      <>
        <FillBar
          bar={bar}
          onBar={setBar}
          counts={counts}
          sections={Boolean(sectionOf)}
          searchOnly={bare}
        />
        {(bar.view === "time" ? [] : historyUnread).map((why) => (
          <p key={why} className="pw-quiet">
            {TIME_WORDS.historyUnread(why)}
          </p>
        ))}
        <div className={drawer ? "pw-split" : "pw-main"}>
          <div className="pw-views">
            {shownItems.length === 0 ? (
              empty
            ) : bar.view === "time" ? (
              <TimeView
                pictures={shownItems.map((x) => x.picture)}
                onHold={onHold}
                selected={selected}
                onSelect={setSelected}
                onOpen={(id) => calls.onOpen(id)}
              />
            ) : (
              <List {...viewProps} drawer={drawer} editors={EDITORS} />
            )}
          </div>
          {drawer ? (
            <aside className="pw-drawer" aria-label={W.pictureOpen}>
              {oneOf(kept.open as string, "drawer")}
            </aside>
          ) : null}
        </div>
      </>
    );

  const bulk =
    ids.length && stage !== "check" ? (
      <Bulk
        stage={stage === "choose" ? "choose" : "fill"}
        ids={ids}
        tool={tool}
        onTool={setTool}
        onEdit={onEdit(ids)}
        worded={selectedPictures.filter((p) => wordsOf(p)).length}
        onTick={(on) => onTick(ids, on)}
        onClear={() => {
          setSelected(new Set());
          setTool(undefined);
        }}
        place={
          <SetPlace
            spots={spotsOf(selectedPictures)}
            onHold={onHold}
            onDone={() => setTool(undefined)}
            guesses={guesses}
            around={around}
          />
        }
        shift={
          <ShiftTime
            spots={spotsOf(selectedPictures)}
            onHold={onHold}
            onDone={() => setTool(undefined)}
          />
        }
        wantsAlt={wantsAlt}
        ticks
      />
    ) : null;

  return (
    <EditorsProvider value={editorsFrom}>
      <TagsProvider value={tagsFrom}>
        <div ref={root} className="pw-root" data-dock={dock} data-stage={stage}>
          {bare ? null : (
            <div className="pw-top">
              <Stages stage={stage} counts={counts} onStage={(s) => setStage(s)} send={send} />
              {stage === "choose" ? (
                <div className="pw-choose">
                  <AddLink label={W.folders} icon="folder" onClick={() => go({ name: "add" })} />
                  {copies.making ? <span className="pw-quiet">{W.making}</span> : null}
                </div>
              ) : null}
              {copies.failed ? (
                <p className="pw-alert" role="alert">
                  {W.copiesFailed(copies.failed)}
                </p>
              ) : null}
            </div>
          )}
          {stage === "check" ? (
            <Check
              album={album}
              items={items}
              held={held}
              away={away}
              onHeld={(change) => keep(album, (k) => ({ ...k, held: change(k.held) }))}
              onSaid={(words) => {
                say(words);
                copies.again();
                again();
              }}
              onDiscard={() => {
                // The files' values stand: the site's edits waiting for them are dropped too.
                void dropWaiting(album, held)
                  .then(() => keep(album, (k) => ({ ...k, held: [], said: W.discarded })))
                  .catch((e: unknown) => say((e as Error).message));
              }}
              onFill={(id) => setStage("fill", { from: "check", ...(id ? { open: id } : {}) })}
              onScreen={inner ? setSub : undefined}
              // A client gallery's last stage is its Send, read again as its edits are written.
              {...(send
                ? {
                    send: (
                      <Send
                        key={held.length}
                        album={album}
                        onBack={() => setStage("fill")}
                        onDone={(words) => {
                          setStage("choose");
                          say(words);
                          again();
                        }}
                      />
                    ),
                  }
                : {})}
            />
          ) : (
            views
          )}
          {saidLine}
          {bulk}
        </div>
      </TagsProvider>
    </EditorsProvider>
  );
};

/** How long what the workspace said stays, in ms. */
const SAID_FOR = 8000;

/** The workspace's old name, while the client galleries still use it. */
export const PictureGrid = PictureWorkspace;
