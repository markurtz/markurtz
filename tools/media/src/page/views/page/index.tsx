// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Page view: the open album's page as the site will show it after the next Sync, laid out by
 * the same compose() the site runs, and edited in place. Its bar is the site's toolbar (Timeline
 * or Map, search, Filter, Sort) with Add and the edits waiting; under it the top with its covers,
 * the intro, what needs a look, the sections in the order they pick, and the timeline's rows. The
 * map tab is the app's map of what the page's filters leave.
 *
 * @module
 */

import { compose, type Filters } from "@markurtz/page-format/compose";
import { useMemo, useState } from "react";
import { EMPTY } from "../../../app/page/edits.ts";
import { Empty } from "../../shared/Empty.tsx";
import { ShownContext, useAlbum, useMedia } from "../../store/media.ts";
import { useStore } from "../../store/store.ts";
import { MapView } from "../map/index.tsx";
import { PageBar } from "./Bar.tsx";
import { type Editor, type Finding, PageContext, type PageView as Shared } from "./context.ts";
import { Editors } from "./Editors.tsx";
import { DEFAULT_LAYOUT, pageItems } from "./model.ts";
import { Notices, SectionList } from "./Notices.tsx";
import { Rows } from "./Rows.tsx";
import { usePageDoc } from "./state.ts";
import { Top } from "./Top.tsx";
import "./page.css";

/** How the view finds at first: the timeline, oldest first, nothing filtered. */
const FIRST: Finding = { tab: "timeline", sort: "oldest", filters: {} as Filters, words: "" };

/** The kinds of album that have a page. */
type PageKind = keyof typeof DEFAULT_LAYOUT;

/** The page of one album: its state starts again when another album opens. */
const AlbumPage = () => {
  const album = useAlbum();
  const media = useMedia();
  const doc = usePageDoc();
  const [finding, setFinding] = useState<Finding>(FIRST);
  const [picked, pick] = useState<string>();
  const [editor, open] = useState<Editor>();
  const kind = (album.data?.kind ?? "album") as PageKind;
  const gallery = kind === "gallery";
  const page = useMemo(() => pageItems(media.data?.pictures ?? [], gallery), [media.data, gallery]);
  const view = useMemo(
    () => (page.parts ? { ...finding, rail: { parts: page.parts } } : finding),
    [finding, page.parts],
  );
  // A page written by hand that doesn't read may not lay out: its pictures show alone then.
  const composed = useMemo(() => {
    try {
      return compose(doc.now.layout, page.items, view);
    } catch {
      return compose(EMPTY, page.items, view);
    }
  }, [doc.now.layout, page.items, view]);
  const shownPictures = useMemo(
    () => composed.items.flatMap((i) => page.pictures.get(i.id) ?? []),
    [composed.items, page.pictures],
  );
  if (doc.error) return <Empty title="This page can't be read.">{doc.error.message}</Empty>;
  if (!doc.state || !album.data) return <p className="muted page-loading">Reading the page…</p>;
  if (doc.state.page.kind === "none" || !(kind in DEFAULT_LAYOUT))
    return (
      <Empty title="No page to lay out.">
        Talks and papers show on their list pages, with no page of their own.
      </Empty>
    );
  const shared: Shared = {
    doc,
    page,
    kind,
    finding,
    setFinding: (patch) => setFinding((f) => ({ ...f, ...patch })),
    composed,
    picked,
    pick,
    open,
  };
  return (
    <PageContext value={shared}>
      <div className="page-view">
        <PageBar />
        {finding.tab === "map" ? (
          <div className="page-map">
            <ShownContext value={shownPictures}>
              <MapView />
            </ShownContext>
          </div>
        ) : (
          <div className="page-scroll">
            <div className="page-sheet">
              <Top />
              <Notices />
              <SectionList />
              <Rows />
            </div>
          </div>
        )}
        <Editors editor={editor} onClose={() => open(undefined)} />
      </div>
    </PageContext>
  );
};

/** The Page view of the open album. */
export const PageView = () => {
  const [album] = useStore((s) => s.album);
  return <AlbumPage key={album} />;
};
