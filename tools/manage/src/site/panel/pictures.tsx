// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Pictures row: the page's pictures in a grid, each with where it stands, and the screens it
 * steps into. A picture opens its details (alt text, caption, tags, its place, Set as cover, Take
 * off the page); picked together, several take one edit; Add pictures attaches a folder; Stage
 * makes the web copies on this machine, which Publish uploads.
 *
 * Words and tags belong to the picture's own files, the photographer's originals, so an edit to
 * them waits: the edits pile up in the panel (and survive the site's reloads), and Save edits
 * shows what each file gains before one press writes them all. Stage then carries them into the
 * page's media.yaml. A cover is the page's, so it is written into page.yaml at once. Taking a
 * picture off the page puts its file on its folder's skip list, so the next Stage takes it off;
 * Put back takes it off that list.
 *
 * Each screen gives the focus somewhere sensible as it opens and closes, and Escape steps back
 * to the grid before it reaches the panel.
 *
 * @module
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Change } from "../../app/albums/types.ts";
import type { EditorProps } from "./registry.ts";
import { TimeView, type TimeViewProps } from "./places/TimeView.tsx";
import { PICTURE_WORDS as W, TIME_WORDS } from "./words.ts";
import {
  albumOf,
  changeLocal,
  type CloudRef,
  dropWaiting,
  type FileEdit,
  type Filter,
  FILTERS,
  GALLERIES,
  heldOfWaiting,
  isOff,
  keep,
  media,
  nameOf,
  numberOf,
  passes,
  skipped,
  statesOf,
  useKept,
  usePictures,
  type View,
  waitingFor,
  withHeld,
} from "./pictures/model.ts";
import { Details, Picked, Thumb, useScreen } from "./pictures/Details.tsx";
import { Add } from "./pictures/Add.tsx";
import { Stage } from "./pictures/Stage.tsx";
import { Save } from "./pictures/Save.tsx";

/** The album a page is, as the live view names it. */
export { albumOf } from "./pictures/model.ts";

/** What the pictures' grid is given: whose pictures, and what their page does with a cover. */
export interface GridProps {
  /** The album, as the media routes name it: a page path, or `studio/clients/<name>`. */
  readonly album: string;
  /** The version of the page's files: the pictures are read again as it changes. */
  readonly stamp: string;
  /** The page's covers, by file number, first first. */
  readonly covers: readonly number[];
  /** Sets the page's covers; none for a client gallery, whose cover is in gallery.yaml. */
  readonly onCover?: (covers: number[]) => void;
  /** A client gallery's: Stage is Send, straight to the client bucket. */
  readonly send?: boolean;
  /**
   * Tells the panel a screen of the grid's own is open, so its Back steps back to the grid. With
   * none, each such screen has its own Back to the grid.
   */
  readonly inner?: EditorProps["inner"];
}

/** Time and place as a screen of its own, headed and focused as it opens. */
const TimeScreen = ({ onBack, ...props }: TimeViewProps & { readonly onBack: () => void }) => {
  const heading = useScreen(onBack);
  return (
    <section>
      <h3 className="live-head" tabIndex={-1} ref={heading}>
        {TIME_WORDS.view}
      </h3>
      <TimeView {...props} />
    </section>
  );
};

/** The Pictures row's editor. */
export const Pictures = ({ page, row, save, inner }: EditorProps) => (
  <PictureGrid
    {...(inner ? { inner } : {})}
    album={albumOf(page.folder)}
    stamp={page.stamp}
    covers={row.covers ?? []}
    // The last cover taken off takes the list off: a page's covers, when it has any, are one or more.
    onCover={(next) =>
      save([next.length ? { path: ["covers"], value: next } : { path: ["covers"] }])
    }
  />
);

/** A page's pictures, or a client gallery's: the grid and the screens it steps into. */
export const PictureGrid = ({ album, stamp, covers, onCover, send = false, inner }: GridProps) => {
  const { media: got, error, again } = usePictures(album, stamp);
  const kept = useKept(album);
  // A client gallery's photos go without alt text: none is asked for there.
  const wantsAlt = !album.startsWith(GALLERIES);
  const { view, said, held } = kept;
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the grid shows again: what was opened from it. */
  const backTo = useRef<string>(undefined);
  const pictures = useMemo(() => (got?.pictures ?? []).map((p) => withHeld(p, held)), [got, held]);
  // Edits made on the site while a folder was away: each whose picture is here now waits for
  // Save edits, which writes it into the files; the rest go on waiting.
  const [away, setAway] = useState(0);
  useEffect(() => {
    if (!got) return undefined;
    let live = true;
    media<Change[]>(`/cloud-edit/waiting?${new URLSearchParams({ album })}`, undefined)
      .then((waiting) => {
        if (!live) return undefined;
        const here = waiting.flatMap((c) => {
          const p = waitingFor(c, got.pictures);
          return p ? [heldOfWaiting(c, p)] : [];
        });
        setAway(waiting.length - here.length);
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
  const shown = pictures.filter((p) => passes(p, filter));

  const say = useCallback(
    (words: string | undefined) => keep(album, (k) => ({ ...k, said: words })),
    [album],
  );
  const open = useCallback(
    (next: View, from?: string): void => {
      if (next.name === "grid") backTo.current = from;
      // A screen opened starts with nothing said; back on the grid, the last word stays.
      keep(album, (k) => ({ ...k, view: next, said: next.name === "grid" ? k.said : undefined }));
    },
    [album],
  );
  const toGrid = (from: string) => () => open({ name: "grid" }, from);
  // On a screen of its own, the panel's Back steps back to the grid, which takes the focus again
  // where it was.
  const from = view.name === "one" ? view.id : view.name;
  useEffect(() => {
    inner?.(
      from === "grid" ? undefined : { to: W.pictures, back: () => open({ name: "grid" }, from) },
    );
  }, [from, inner, open]);
  useEffect(() => () => inner?.(undefined), [inner]);

  // Back on the grid, the focus goes to what was opened from it.
  useEffect(() => {
    const to = backTo.current;
    if (view.name !== "grid" || !to) return;
    backTo.current = undefined;
    root.current?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(to)}"]`)?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- on each return to the grid
  }, [view.name]);

  /** Runs a write, says how it went, and reads the pictures again. */
  const doing = useCallback(
    async (what: () => Promise<void>, done: string): Promise<void> => {
      setBusy(true);
      try {
        await what();
        say(done);
      } catch (e) {
        say((e as Error).message);
      } finally {
        setBusy(false);
        again();
      }
    },
    [again, say],
  );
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
  /** Holds an edit of pictures' files for Save edits: nothing is written yet. */
  const onFiles =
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

  if (error) return <p role="alert">{W.unread(error)}</p>;
  if (!got) return <p className="quiet">{W.reading}</p>;

  const waitingBar = held.length ? (
    <section className="pic-held" aria-label={W.waitingEdits(held.length)}>
      <p>{W.waitingEdits(held.length)}</p>
      <button
        type="button"
        className="action"
        data-primary
        data-focus="save"
        onClick={() => open({ name: "save" })}
      >
        {W.saveEdits}
      </button>
      <button
        type="button"
        className="action"
        onClick={() => {
          // The files' values stand: the site's edits waiting for them are dropped too.
          void dropWaiting(album, held)
            .then(() => keep(album, (k) => ({ ...k, held: [], said: W.discarded })))
            .catch((e: unknown) => say((e as Error).message));
          root.current?.querySelector<HTMLElement>('[data-focus="add"]')?.focus();
        }}
      >
        {W.discard}
      </button>
    </section>
  ) : null;
  const saidLine = (
    <output className="live-said" aria-live="polite">
      {said ?? ""}
    </output>
  );

  const body = (() => {
    if (view.name === "places")
      // Until the picture views land: Time and place by itself, over every picture.
      return (
        <TimeScreen
          onBack={toGrid("places")}
          pictures={(got?.pictures ?? []).map((p) => withHeld(p, held))}
          held={held}
          selected={picked}
          onSelect={setPicked}
          onOpen={(id) => open({ name: "one", id })}
          onHold={(edits, words) =>
            keep(album, (k) => ({ ...k, held: [...k.held, ...edits], said: words }))
          }
        />
      );
    if (view.name === "add")
      return (
        <Add
          album={album}
          onBack={toGrid("add")}
          onDone={(words) => {
            say(words);
            again();
          }}
        />
      );
    if (view.name === "stage")
      return (
        <Stage
          album={album}
          send={send}
          noAlt={wantsAlt ? pictures.filter((p) => p.mark !== undefined && !p.facts.alt).length : 0}
          onBack={toGrid("stage")}
          onDone={(words) => {
            say(words);
            open({ name: "grid" }, "stage");
            again();
          }}
        />
      );
    if (view.name === "save")
      return (
        <Save
          album={album}
          held={held}
          onBack={toGrid("save")}
          onDone={(words) => {
            keep(album, (k) => ({ ...k, held: [], said: words }));
            open({ name: "grid" }, "stage");
            again();
          }}
          onHeld={(left) => keep(album, (k) => ({ ...k, held: left }))}
        />
      );
    if (view.name === "one") {
      const picture = pictures.find((p) => p.id === view.id);
      if (picture)
        return (
          <Details
            picture={picture}
            covers={covers}
            wantsAlt={wantsAlt}
            busy={busy}
            onBack={toGrid(picture.id)}
            onFiles={onFiles([picture.id])}
            onCover={
              onCover &&
              ((next) => {
                onCover(next);
                say(next.includes(numberOf(picture) as number) ? W.coverSet : W.coverOff);
              })
            }
            onOff={(off) =>
              void doing(
                () => changeLocal((local) => skipped(local, album, filesOf([picture.id]), off)),
                off ? W.tookOff(nameOf(picture)) : W.putBackDone(nameOf(picture)),
              )
            }
          />
        );
    }
    return null;
  })();
  if (body)
    return (
      <div ref={root} className="pic-root">
        {inner ? null : (
          <button type="button" className="action" onClick={() => open({ name: "grid" }, from)}>
            {W.back}
          </button>
        )}
        {view.name === "save" ? null : waitingBar}
        {body}
        {saidLine}
      </div>
    );

  const waiting = pictures.filter((p) => p.mark !== undefined).length;
  return (
    <div ref={root} className="pic-root">
      <section className="pics" aria-label={W.pictures}>
        <div className="pic-bar">
          <button
            type="button"
            className="action"
            data-focus="add"
            onClick={() => open({ name: "add" })}
          >
            {W.addPictures}
          </button>
          <button
            type="button"
            className="action"
            data-focus="places"
            onClick={() => open({ name: "places" })}
          >
            {TIME_WORDS.view}
          </button>
          <button
            type="button"
            className="action"
            data-focus="stage"
            data-primary={waiting ? true : undefined}
            onClick={() => open({ name: "stage" })}
          >
            {send ? (waiting ? W.sendN(waiting) : W.send) : waiting ? W.stageN(waiting) : W.stage}
          </button>
        </div>
        {waitingBar}
        <fieldset className="pic-filters">
          <legend>{W.show}</legend>
          {FILTERS.filter((f) => wantsAlt || f !== "alt").map((f) => (
            <button
              key={f}
              type="button"
              className="chip"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === "waiting" && send ? W.waitingSend : W.filter[f]}{" "}
              {pictures.filter((p) => passes(p, f)).length}
            </button>
          ))}
        </fieldset>
        {got.offline.length ? <p className="quiet">{W.offline(got.offline)}</p> : null}
        {away ? <p className="quiet">{W.waitAway(away)}</p> : null}
        {picked.size ? (
          <Picked
            count={picked.size}
            busy={busy}
            onFiles={onFiles([...picked])}
            onClear={() => setPicked(new Set())}
          />
        ) : null}
        {saidLine}
        {shown.length ? (
          <ul className="pic-grid">
            {shown.map((p) => {
              const name = nameOf(p);
              const states = statesOf(p, covers, wantsAlt);
              return (
                <li key={p.id} className="pic-tile" data-off={isOff(p) ? true : undefined}>
                  <button
                    type="button"
                    className="pic-open"
                    data-focus={p.id}
                    title={name}
                    aria-label={[name, ...states].join(", ")}
                    onClick={() => open({ name: "one", id: p.id })}
                  >
                    <Thumb picture={p} className="pic-thumb" />
                  </button>
                  {states.length ? (
                    <span className="pic-states" aria-hidden="true">
                      {states.slice(0, 2).join(" · ")}
                    </span>
                  ) : null}
                  {p.stack ? (
                    <label className="pic-pick">
                      <input
                        type="checkbox"
                        checked={picked.has(p.id)}
                        onChange={(e) => {
                          const next = new Set(picked);
                          if (e.target.checked) next.add(p.id);
                          else next.delete(p.id);
                          setPicked(next);
                        }}
                      />
                      <span className="vh">{W.pick(name)}</span>
                    </label>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="quiet">{pictures.length ? W.noneShown : W.none}</p>
        )}
      </section>
    </div>
  );
};
