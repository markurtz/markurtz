// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The window, around one album: the top bar; on the left the album (folded, a rail); in the
 * middle its pictures in one of five views; on the right the pictures picked, or what is in view
 * when none is. Nothing runs along the foot. Every part folds and is remembered, `[` and `]`
 * folding the sides, and the side columns' inner edges drag to resize them. The shell also keeps
 * the one review of a write to files, the one of a cloud edit, and the toasts, lent to every part
 * through {@link ShellContext}.
 *
 * @module
 */

import { type CSSProperties, useCallback, useMemo, useState } from "react";
import { AlbumColumn, AlbumRail } from "../album/index.tsx";
import {
  answer,
  api,
  type Change,
  type CloudPreview,
  type Previewed,
  useMode,
  useNews,
  type Written,
} from "../api.ts";
import { ChangesKeeper, useCloudChanges } from "../changes/index.tsx";
import { CloudReview, Keepers, PaintBar, PendingParts } from "../dock/index.tsx";
import { InView } from "../inview/index.tsx";
import { SelectionPanel } from "../panel/index.tsx";
import { SelectionBar } from "../select/index.tsx";
import { Empty } from "../shared/Empty.tsx";
import { Help, Skeleton, Toasts, useToasts } from "../shared/Overlays.tsx";
import { Review } from "../shared/Review.tsx";
import { isFiltered } from "../filters/facets.ts";
import { useMedia, useShown } from "../store/media.ts";
import { useFold, useStore, type ViewName } from "../store/store.ts";
import { GalleryView } from "../views/gallery/index.tsx";
import { MapView } from "../views/map/index.tsx";
import { SingleView } from "../views/single/index.tsx";
import { TableView } from "../views/table/index.tsx";
import { TimelineView } from "../views/timeline/index.tsx";
import { ShellContext } from "./context.ts";
import { useShellKeys } from "./keys.ts";
import { MiddleBar } from "./MiddleBar.tsx";
import { Resizer, useColumns } from "./Resizer.tsx";
import { TopBar } from "./TopBar.tsx";
import { Unchecked } from "./Unchecked.tsx";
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

/** The middle: the album's pictures in the view picked, or why there are none. */
const Middle = () => {
  const [album] = useStore((s) => s.album);
  const [view] = useStore((s) => s.view);
  const [filtered, store] = useStore((s) => isFiltered(s.filter));
  const media = useMedia();
  const shown = useShown();
  const View = VIEW_PARTS[view];
  if (album === undefined)
    return (
      <Empty title="Choose an album.">Its pictures show here, from the site and its folders.</Empty>
    );
  if (media.isPending) return <Skeleton />;
  if (media.error) return <Empty title="This album can't be read.">{media.error.message}</Empty>;
  if (!media.data.pictures.length)
    return <Empty title="Nothing here yet.">Attach a folder to add its pictures.</Empty>;
  // The map keeps drawing with nothing shown: its places and history still help.
  if (filtered && !shown.length && view !== "map")
    return (
      <Empty
        title="No pictures match these filters."
        action={
          <button type="button" className="btn" onClick={store.clearFilter}>
            Clear filters
          </button>
        }
      >
        Take a filter off, or clear them all.
      </Empty>
    );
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
  const [, store] = useStore((s) => s.widths);
  const [left, foldLeft] = useFold("shell.left");
  const [right, foldRight] = useFold("shell.right");
  const columns = useColumns(left, right);
  const [review, setReview] = useState<Previewed>();
  const [cloud, setCloud] = useState<{ preview: CloudPreview; sent?: readonly Change[] }>();
  const [help, setHelp] = useState(false);
  const [writes, setWrites] = useState(0);
  const toasts = useToasts();
  const { taken } = useCloudChanges();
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
    () => ({
      review: setReview,
      cloud: (preview: CloudPreview, sent?: readonly Change[]) =>
        setCloud(sent ? { preview, sent } : { preview }),
      tell: toasts.push,
      jobs,
      writes,
    }),
    [toasts.push, jobs, writes],
  );
  return (
    <ShellContext.Provider value={services}>
      <Keepers>
        <div
          className={dev ? "shell dev" : "shell"}
          data-left={left ? "open" : "rail"}
          data-right={right ? "open" : "closed"}
          style={
            {
              ...(left ? { "--left-width": `${columns.left.width}px` } : {}),
              ...(right ? { "--right-width": `${columns.right.width}px` } : {}),
            } as CSSProperties
          }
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
            <div className="side-body">{left ? <AlbumColumn /> : <AlbumRail />}</div>
            {left && <Resizer side="left" {...columns.left} />}
          </aside>
          <main className="middle">
            <Unplugged />
            <MiddleBar />
            <SelectionBar />
            <PaintBar />
            <Unchecked />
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
            {right && <Resizer side="right" {...columns.right} />}
            {right && (
              <div className="side-body">
                <Right />
                <PendingParts />
              </div>
            )}
          </aside>
        </div>
      </Keepers>
      {help && <Help onClose={() => setHelp(false)} />}
      {review && (
        <Review
          key={review.id}
          preview={review}
          onClose={() => setReview(undefined)}
          onWritten={written}
        />
      )}
      {cloud && (
        <CloudReview
          key={cloud.preview.id}
          preview={cloud.preview}
          onClose={() => setCloud(undefined)}
          onWritten={() => {
            // The changes it was sent leave the list, for the pictures it wrote; the rest stay.
            if (cloud.sent) taken(cloud.sent);
          }}
        />
      )}
      <Toasts toasts={toasts.toasts} onDismiss={toasts.dismiss} />
      <ChangesKeeper />
    </ShellContext.Provider>
  );
};
