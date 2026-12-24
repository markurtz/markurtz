// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The picture workspace: a page's pictures in three stages and three views.
 *
 * - Choose: the attached folders' pictures and the site's in one list; tick what goes on the site.
 *   Only ticked pictures go; the page keeps its ticked list. Folders attaches folders. Web copies
 *   are made in the background as soon as a tick changes, so there is no Stage step.
 * - Fill in: words, tags, places and times in the List, Grid or Time and place view.
 * - Publish: what goes up and what is blocked; Publish writes the originals and puts the changes
 *   live, Save originals only writes them without publishing.
 *
 * The three views share one bar (view, group by, sort, filter, search) and one selection, which
 * brings up the bulk bar. Nothing is ordered by hand: the order is the sort's, inside the group.
 * One picture opens by the panel's width: a screen of its own at Panel, in place at Wide, in the
 * drawer at Full.
 *
 * Words and tags belong to the picture's own files, the photographer's originals, so an edit to
 * them waits for Publish: the edits pile up in the panel (and survive the site's reloads). A cover
 * is the page's, so it is written into page.yaml at once. Unticking a picture puts its file on its
 * folder's skip list; ticking it takes it off.
 *
 * @module
 */

import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Change, Picture } from "../../app/albums/types.ts";
import { useDock } from "./kit/dock.ts";
import { Add as AddLink, BackTo } from "./kit/parts.tsx";
import { useChangeCount } from "./live.tsx";
import { ChangedContext, type EditorProps } from "./registry.ts";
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
  useKept,
  usePictures,
  type View,
  waitingFor,
  withHeld,
} from "./pictures/model.ts";
import { Add } from "./pictures/Add.tsx";
import { Stages, type Stage, ViewBar } from "./pictures/Bar.tsx";
import { Bulk } from "./pictures/Bulk.tsx";
import { Grid } from "./pictures/Grid.tsx";
import { List } from "./pictures/List.tsx";
import { One } from "./pictures/One.tsx";
import type { BulkTool, Item, ViewProps } from "./pictures/parts.tsx";
import { sectionNamesOf, sectionOfPicture } from "./structure/sections.ts";
import { PublishStage, publishCount } from "./pictures/PublishStage.tsx";
import {
  allTagsOf,
  type BarState,
  camerasOf,
  FIRST_BAR,
  type Guess,
  guessed,
  groupsOf,
  needsPlace,
  passes,
  stateOf,
} from "./pictures/shape.ts";
import { Send } from "./pictures/Stage.tsx";
import { useBackgroundCopies } from "./pictures/copies.ts";
import { WORKSPACE_WORDS as W } from "./pictures/words.ts";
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
  /** A client gallery's: its Publish is Send, straight to the client bucket. */
  readonly send?: boolean;
  /**
   * Tells the panel a screen of the workspace's own is open, so its Back steps back to the views.
   * With none, each such screen has its own Back.
   */
  readonly inner?: EditorProps["inner"];
  /** Opens the panel's Publish, which puts every page live. */
  readonly onPublish?: () => void;
  /** Shows some of the page's pictures only: a section's. Every count is of these. */
  readonly only?: (p: Picture) => boolean;
  /** Only the views: no stages, for a section's screen. */
  readonly bare?: boolean;
  /** The view to start in, the first time. */
  readonly view?: BarState["view"];
  /** The section each picture lands in, for Group by section and Used in. */
  readonly sectionOf?: (p: Picture) => string;
  /** The page's sections in order, for Group by section. */
  readonly sections?: readonly string[];
  /** The page's address, for where the site uses each picture; none for a client gallery. */
  readonly address?: string;
  /** The page's folder, for its count of changes as Changes and the foot say it; none for a gallery. */
  readonly folder?: string;
}

/** The Pictures row's editor. */
export const Pictures = ({ page, row, save, inner, go }: EditorProps) => (
  <PictureWorkspace
    {...(inner ? { inner } : {})}
    {...(go ? { onPublish: () => go({ name: "tool", tool: "publish" }) } : {})}
    album={albumOf(page.folder)}
    folder={page.folder}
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

/** A page's pictures, or a client gallery's: the stages, the views, and one picture. */
export const PictureWorkspace = ({
  album,
  stamp,
  covers,
  onCover,
  send = false,
  inner,
  onPublish,
  only,
  bare = false,
  view: firstView,
  sectionOf,
  sections,
  address,
  folder,
}: WorkspaceProps) => {
  const dock = useDock();
  // A page's stage bar counts its changes as its card in Changes does, and the foot.
  const pageCount = useChangeCount(useContext(ChangedContext), folder ?? GALLERIES);
  const { media: got, error, again } = usePictures(album, stamp);
  const kept = useKept(album);
  // A client gallery's photos go without alt text: none is asked for there.
  const wantsAlt = !album.startsWith(GALLERIES);
  const placed = wantsAlt && needsPlace(album);
  const { view, said, held } = kept;
  const stage: Stage = bare ? "fill" : (kept.stage ?? "choose");
  // A section's list keeps its own bar, apart from the page's: the List view by time and day, with
  // a search.
  const [bareBar, setBareBar] = useState<BarState>({ ...FIRST_BAR, view: firstView ?? "list" });
  const bar = bare
    ? bareBar
    : (kept.bar ?? (firstView ? { ...FIRST_BAR, view: firstView } : FIRST_BAR));
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [tool, setTool] = useState<BulkTool>();
  /** Edits made on the site whose pictures' folders aren't here: they wait on. */
  const [away, setAway] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // A place set from a row, a day or the bulk bar hands the focus back there once the page is drawn again.
  usePlaceBack(root);
  /** Where the focus goes once the views show again: what was opened from them. */
  const backTo = useRef<string>(undefined);
  const copies = useBackgroundCopies(album, !send, kept.held);

  const pictures = useMemo(
    () => (got?.pictures ?? []).filter((p) => !only || only(p)).map((p) => withHeld(p, held)),
    [got, held, only],
  );
  const guesses = useGuesses(pictures);
  const items: Item[] = useMemo(
    () =>
      pictures.map((picture) => ({
        picture,
        state: stateOf(picture, { album, placed, wantsAlt }),
      })),
    [pictures, album, placed, wantsAlt],
  );
  const toCheck = useCallback((p: Picture) => guessed(guesses, p), [guesses]);
  const shown = items.filter((x) => passes(x.picture, x.state, bar.shown, toCheck));
  const groups = groupsOf(
    shown,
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
  const go = useCallback(
    (next: View, from?: string): void => {
      if (next.name === "work") backTo.current = from;
      keep(album, (k) => ({ ...k, view: next }));
    },
    [album],
  );
  const setBar = (next: BarState): void =>
    bare ? setBareBar(next) : keep(album, (k) => ({ ...k, bar: next }));
  const setStage = (next: Stage): void => keep(album, (k) => ({ ...k, stage: next }));
  const setOpen = (id: string | undefined): void => keep(album, (k) => ({ ...k, open: id }));

  // On a screen of its own, the panel's Back steps back to the views, which take the focus again
  // where they were.
  const from = view.name === "one" ? view.id : view.name;
  /** A screen the Publish stage opens (Save originals): the panel's Back steps back from it. */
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
    // Folders is the Choose stage's own button: back from the folders, the focus is on it.
    const at =
      root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(to)}"]`) ??
      (to === "add" ? root.current?.querySelector<HTMLElement>(".pw-choose button") : null);
    at?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- on each return to the views
  }, [view.name]);
  // Escape clears the selection first, before it steps back.
  const anySelected = selected.size > 0;
  useEffect(() => {
    const at = root.current;
    if (!at || !anySelected) return undefined;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || (e.target as HTMLElement).closest("input, textarea, select"))
        return;
      e.preventDefault();
      e.stopPropagation();
      setSelected(new Set());
      setTool(undefined);
    };
    at.addEventListener("keydown", key);
    return () => at.removeEventListener("keydown", key);
  });
  // A picture gone since it was opened: back to the views.
  useEffect(() => {
    if (got && view.name === "one" && !got.pictures.some((p) => p.id === view.id))
      go({ name: "work" });
  }, [got, view, go]);
  // A picture's own screen is the Panel's: wider, it opens in place or in the drawer instead.
  useEffect(() => {
    if (view.name === "one" && dock !== "panel" && bar.view === "list") {
      keep(album, (k) => ({ ...k, view: { name: "work" }, open: view.id }));
    }
  }, [album, dock, view, bar.view]);

  const filesOf = (ids: Iterable<string>): string[] =>
    [...ids].flatMap(
      (id) => pictures.find((p) => p.id === id)?.stack?.files.map((f) => f.file) ?? [],
    );
  /** The site's copies of the pictures with no files here. */
  const cloudOf = (ids: Iterable<string>): CloudRef[] =>
    [...ids].flatMap((id) => {
      const p = pictures.find((q) => q.id === id);
      return p && !p.stack && p.cloud ? [p.cloud.ref] : [];
    });
  /** Keeps an edit of pictures' files for Publish: nothing is written yet. */
  const onEdit =
    (ids: readonly string[]) =>
    (title: string, edit: Omit<FileEdit, "files">): void => {
      const files = filesOf(ids);
      const cloud = cloudOf(ids);
      /* v8 ignore next -- a guard: every picture shown has its files or its site entry */
      if (!files.length && !cloud.length) return;
      keep(album, (k) => ({
        ...k,
        said: W.heldEdit(title),
        held: [...k.held, { title, edit: { ...edit, files, ...(cloud.length ? { cloud } : {}) } }],
      }));
    };
  const onHold = (edits: readonly Held[], words: string): void =>
    keep(album, (k) => ({ ...k, held: [...k.held, ...edits], said: words }));
  const onAccept = (guess: Guess): void => {
    if (guess.accept?.length) onHold(guess.accept, W.heldEdit(guess.text));
  };
  const onTick = (ids: readonly string[], on: boolean): void => {
    const states = new Map(items.map((x) => [x.picture.id, x.state]));
    const can = new Set(ids.filter((id) => states.get(id)?.canTick));
    const chosen = items.map((x) => x.picture).filter((p) => can.has(p.id));
    if (!chosen.length || !got) return;
    void tickPictures(album, got.ticked.stamp, chosen, on)
      .then(() => {
        say(on ? W.ticked(ids.length) : W.unticked(ids.length));
        copies.again();
        again();
        return undefined;
      })
      .catch((e: unknown) => say((e as Error).message));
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
        guesses={guesses}
        covers={covers}
        onCover={onCoverSaid}
        onEdit={onEdit([id])}
        onTick={(on) => onTick([id], on)}
        onAccept={onAccept}
        onStep={onStep(id)}
        onClose={() => {
          if (mode === "screen") go({ name: "work" }, id);
          else {
            setOpen(undefined);
            root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(id)}"]`)?.focus();
          }
        }}
        usedIn={sectionOf?.(item.picture)}
        page={address === undefined ? undefined : { address, stamp }}
        wantsAlt={wantsAlt}
        ticks={!send}
      />
    );
  };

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
    (view.name === "one" && dock === "panel") ||
    (view.name === "one" && bar.view !== "list")
  )
    return (
      <div ref={root} className="pw-root">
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
    );

  const allCount = items.length;
  const onCount = items.filter((x) => x.state.on).length;
  const checkCount = items.filter((x) => x.state.needs.length || toCheck(x.picture)).length;
  const counts = {
    choose: W.chooseSays(allCount, onCount),
    fill: W.fillSays(checkCount),
    publish: W.publishSays(
      folder === undefined ? publishCount(items, held) : (pageCount ?? publishCount(items, held)),
    ),
  };
  const ids = [...selected].filter((id) => items.some((x) => x.picture.id === id));
  const selectedPictures = pictures.filter((p) => selected.has(p.id));
  const viewProps: ViewProps = {
    groups,
    covers,
    selected,
    onSelect: setSelected,
    open: dock === "panel" ? undefined : kept.open,
    onOpen: (id) => {
      if (!id) setOpen(undefined);
      else if (dock === "panel" || (dock === "wide" && bar.view !== "list"))
        go({ name: "one", id }, id);
      else setOpen(id);
    },
    guesses,
    onTick,
    onEdit,
    onAccept,
    onGroupTool: (group, t) => {
      setSelected(new Set(group));
      setTool(t);
    },
    one: (id) => oneOf(id, "inline"),
    wantsAlt,
    ticks: !send,
    dated: bar.group !== "day",
    drawer: false,
  };
  const drawer =
    dock === "full" && kept.open !== undefined && items.some((x) => x.picture.id === kept.open);

  const views = (
    <>
      <ViewBar
        bar={bar}
        onBar={setBar}
        count={shown.length}
        all={allCount}
        cameras={camerasOf(pictures)}
        tags={allTagsOf(pictures)}
        sections={Boolean(sectionOf)}
        searchOnly={bare}
      />
      {got.offline.length ? <p className="pw-quiet">{W.offline(got.offline)}</p> : null}
      <div className={drawer ? "pw-split" : "pw-main"}>
        <div className="pw-views">
          {shown.length === 0 ? (
            <p className="pw-quiet">{allCount ? W.noneShown : only ? W.noneHere : W.none}</p>
          ) : bar.view === "grid" ? (
            <Grid {...viewProps} drawer={drawer} />
          ) : bar.view === "time" ? (
            <TimeView
              pictures={shown.map((x) => x.picture)}
              held={held}
              onHold={onHold}
              selected={selected}
              onSelect={setSelected}
              onOpen={(id) => viewProps.onOpen(id)}
            />
          ) : (
            <List {...viewProps} drawer={drawer} />
          )}
        </div>
        {drawer ? (
          <aside className="pw-drawer">{oneOf(kept.open as string, "drawer")}</aside>
        ) : null}
      </div>
      {ids.length ? (
        <Bulk
          ids={ids}
          tool={tool}
          onTool={setTool}
          onEdit={onEdit(ids)}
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
          ticks={!send}
        />
      ) : null}
    </>
  );

  return (
    <div ref={root} className="pw-root" data-dock={dock}>
      {bare ? null : (
        <div className="pw-top">
          <Stages stage={stage} counts={counts} onStage={setStage} send={send} />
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
      {stage === "publish" ? (
        send ? (
          <Send
            album={album}
            onBack={() => setStage("fill")}
            onDone={(words) => {
              say(words);
              setStage("choose");
              again();
            }}
          />
        ) : (
          <PublishStage
            album={album}
            items={items}
            held={held}
            away={away}
            onHeld={(left) => keep(album, (k) => ({ ...k, held: left }))}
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
            onBlocked={() => {
              setBar({ ...bar, shown: { state: "blocked" } });
              setStage("fill");
            }}
            onPublish={() => onPublish?.()}
            onScreen={inner ? setSub : undefined}
          />
        )
      ) : (
        views
      )}
      {saidLine}
    </div>
  );
};

/** The workspace's old name, while the client galleries still use it. */
export const PictureGrid = PictureWorkspace;
