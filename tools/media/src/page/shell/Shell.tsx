// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The window, around one album: the top bar; on the left the album (folded, a rail); in the
 * middle its pictures in one of five views; on the right the pictures picked, or what is in view
 * when none is; the bar of counters along the foot. Every part folds and is remembered, `[` and
 * `]` folding the sides. The shell also keeps the one review and the toasts, lent to every part
 * through {@link ShellContext}.
 *
 * @module
 */

import { useCallback, useMemo, useState } from "react";
import { AlbumColumn, AlbumRail } from "../album/index.tsx";
import { answer, api, type Previewed, useMode, useNews, type Written } from "../api.ts";
import { Dock } from "../dock/index.tsx";
import { InView } from "../inview/index.tsx";
import { SelectionPanel } from "../panel/index.tsx";
import { SelectionBar } from "../select/index.tsx";
import { Empty, Help, Skeleton, Toasts, useToasts } from "../shared/Overlays.tsx";
import { Review } from "../shared/Review.tsx";
import { statusOf, useMedia, useShown } from "../store/media.ts";
import { NO_FILTER, useFold, useStore, type ViewName } from "../store/store.ts";
import { GalleryView } from "../views/gallery/index.tsx";
import { MapView } from "../views/map/index.tsx";
import { SingleView } from "../views/single/index.tsx";
import { TableView } from "../views/table/index.tsx";
import { TimelineView } from "../views/timeline/index.tsx";
import { ChangesKeeper } from "../changes/index.tsx";
import { ShellContext } from "./context.ts";
import { useShellKeys } from "./keys.ts";
import { MiddleBar } from "./MiddleBar.tsx";
import { TopBar } from "./TopBar.tsx";
import { Unplugged } from "./Unplugged.tsx";
import "./shell.css";

/** Each view, by name. */
const VIEW_PARTS: Readonly<Record<ViewName, () => React.JSX.Element | null>> = {
  gallery: GalleryView,
  single: SingleView,
  table: TableView,
  map: MapView,
  timeline: TimelineView,
};

/** One reason none of an album's pictures go, with the pictures it holds back. */
interface Held {
  readonly text: string;
  readonly ids: readonly string[];
}

/** How many pictures, with the verb for one or for many. */
const count = (ids: readonly string[], one: string, many: string): string =>
  `${ids.length} ${ids.length === 1 ? one : many}`;

/**
 * Why After sync shows none of an album's pictures, reason by reason, each with a way to see its
 * pictures: those blocked (by each reason), those its rule doesn't pick, and those with no place
 * to go.
 */
const NoneGoing = () => {
  const media = useMedia();
  const [album, store] = useStore((s) => s.album);
  const pictures = media.data?.pictures ?? [];
  const n = pictures.length;
  const blocked = new Map<string, string[]>();
  const unpicked: string[] = [];
  const nowhere: string[] = [];
  for (const p of pictures) {
    const status = statusOf(p, album);
    if (status === "blocked") {
      const why = p.stack?.standings.find((s) => s.to === album)?.why?.join(", ") ?? "";
      blocked.set(why, [...(blocked.get(why) ?? []), p.id]);
    } else if (status === "not selected") unpicked.push(p.id);
    else nowhere.push(p.id);
  }
  const held: Held[] = [
    ...[...blocked].map(([why, ids]) => ({
      text: `${count(ids, "is blocked", "are blocked")}${why ? `: ${why}` : ""}.`,
      ids,
    })),
    ...(unpicked.length
      ? [
          {
            text: `${count(unpicked, "isn't", "aren't")} picked by the album's rule.`,
            ids: unpicked,
          },
        ]
      : []),
    ...(nowhere.length
      ? [
          {
            text: `${count(nowhere, "has", "have")} no place to go yet: see Warnings.`,
            ids: nowhere,
          },
        ]
      : []),
  ];
  return (
    <div className="empty-state">
      <p className="empty-title">
        None of the {n} {n === 1 ? "picture" : "pictures"} here goes at the next Sync.
      </p>
      <ul className="none-going muted">
        {held.map((h) => (
          <li key={h.text}>
            {h.text}{" "}
            <button
              type="button"
              className="btn btn--sm"
              aria-label={`Show them: ${h.text}`}
              onClick={() => store.setFilter({ only: h.ids })}
            >
              Show them
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** The middle: the album's pictures in the view picked, or why there are none. */
const Middle = () => {
  const [album] = useStore((s) => s.album);
  const [view] = useStore((s) => s.view);
  const [side] = useStore((s) => s.side);
  const [filter] = useStore((s) => s.filter);
  const media = useMedia();
  const shown = useShown();
  const View = VIEW_PARTS[view];
  if (album === undefined)
    return (
      <Empty title="Pick an album.">Its pictures show here, from the cloud and its folders.</Empty>
    );
  if (media.isPending) return <Skeleton />;
  if (media.error) return <Empty title="This album can't be read.">{media.error.message}</Empty>;
  if (!media.data.pictures.length)
    return <Empty title="Nothing here yet.">Attach a folder to add its pictures.</Empty>;
  const unfiltered = JSON.stringify(filter) === JSON.stringify(NO_FILTER);
  if (!shown.length && side === "after" && unfiltered) return <NoneGoing />;
  return <View />;
};

/** The right column: the pictures picked, or what is in view. */
const Right = () => {
  const [picked] = useStore((s) => s.selected.size > 0);
  return picked ? <SelectionPanel /> : <InView />;
};

export const Shell = () => {
  const jobs = useNews();
  const dev = useMode().data?.dev === true;
  const [, store] = useStore((s) => s.album);
  const [left, foldLeft] = useFold("shell.left");
  const [right, foldRight] = useFold("shell.right");
  const [review, setReview] = useState<Previewed>();
  const [help, setHelp] = useState(false);
  const [writes, setWrites] = useState(0);
  const toasts = useToasts();
  const onHelp = useCallback(() => setHelp(true), []);
  useShellKeys(store, review !== undefined || help, onHelp);
  /** Previews undoing a write, from its toast: the review shows what it would put back. */
  const undo = useCallback(
    async (log: string): Promise<void> => {
      try {
        setReview(await answer(api.log[":id"].undo.$post({ param: { id: log } })));
      } catch (error) {
        toasts.push({ text: (error as Error).message, tone: "problem" });
      }
    },
    [toasts],
  );
  /** Says what a write did, with Undo and the folders Lightroom should read again. */
  const written = (title: string, done: Written): void => {
    setWrites((n) => n + 1);
    const lightroom = done.lightroom.map((d) => d.slice(d.lastIndexOf("/") + 1)).join(", ");
    toasts.push({
      text: `${title}: wrote ${done.written} ${done.written === 1 ? "file" : "files"}${done.failed.length ? `, ${done.failed.length} failed` : ""}.`,
      ...(lightroom ? { more: `In Lightroom, Read Metadata from Files in ${lightroom}.` } : {}),
      ...(done.failed.length ? { tone: "problem" as const } : {}),
      ...(done.log === undefined || "records" in done
        ? {}
        : { action: { label: "Undo", run: () => void undo(done.log as string) } }),
    });
  };
  const services = useMemo(
    () => ({ review: setReview, tell: toasts.push, jobs, writes }),
    [toasts.push, jobs, writes],
  );
  return (
    <ShellContext.Provider value={services}>
      <div
        className={dev ? "shell dev" : "shell"}
        data-left={left ? "open" : "rail"}
        data-right={right ? "open" : "closed"}
      >
        <TopBar onHelp={onHelp} />
        <aside className="left">
          <button
            type="button"
            className="fold-side"
            aria-label={left ? "Fold the album" : "Open the album"}
            aria-keyshortcuts="["
            aria-expanded={left}
            onClick={() => foldLeft()}
          />
          {left ? <AlbumColumn /> : <AlbumRail />}
        </aside>
        <main className="middle">
          <Unplugged />
          <MiddleBar />
          <SelectionBar />
          <div className="view">
            <Middle />
          </div>
        </main>
        <aside className="right" aria-label="Details">
          <button
            type="button"
            className="fold-side"
            aria-label={right ? "Fold the details" : "Open the details"}
            aria-keyshortcuts="]"
            aria-expanded={right}
            onClick={() => foldRight()}
          />
          {right && <Right />}
        </aside>
        <footer className="dock">
          <Dock />
        </footer>
      </div>
      {help && <Help onClose={() => setHelp(false)} />}
      {review && (
        <Review
          key={review.id}
          preview={review}
          onClose={() => setReview(undefined)}
          onWritten={written}
        />
      )}
      <Toasts toasts={toasts.toasts} onDismiss={toasts.dismiss} />
      <ChangesKeeper />
    </ShellContext.Provider>
  );
};
