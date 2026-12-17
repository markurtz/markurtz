// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { answer, api, type Previewed, useNews, type Written } from "./api.ts";
import { guessedPlaces } from "./edit.ts";
import { CloudPanel } from "./Cloud.tsx";
import { Grid, type GridHandle } from "./Grid.tsx";
import { Inspector, type Section } from "./Inspector.tsx";
import { JobTray } from "./JobTray.tsx";
import { type Arrow, byDay, type Filter, filtered, moved, rowsOf } from "./model.ts";
import { MapView } from "./MapView.tsx";
import { History } from "./History.tsx";
import { Empty, Help, Preview, Skeleton, Toasts, useToasts } from "./Overlays.tsx";
import { Review } from "./Review.tsx";
import { FacesPanel } from "./FacesPanel.tsx";
import { SheetsPanel } from "./SheetsPanel.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { TagsPanel } from "./TagsPanel.tsx";
import { TimelineView } from "./TimelineView.tsx";
import { TopBar, type View } from "./TopBar.tsx";

/** The keys that open an inspector section. */
const SECTION_KEYS: Readonly<Record<string, Section>> = {
  t: "tags",
  p: "place",
  k: "time",
  a: "words",
};

/** The keys that move. */
const ARROWS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** Whether a key press is typing into a field. */
const typing = (e: KeyboardEvent): boolean =>
  e.target instanceof HTMLElement && /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

export const App = () => {
  const jobs = useNews();
  const library = useQuery({ queryKey: ["library"], queryFn: () => answer(api.library.$get()) });
  const [folder, setFolder] = useState<string>();
  const [filter, setFilter] = useState<Filter>({ words: "", status: "", item: "" });
  const [view, setView] = useState<View>("grid");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<string>();
  const [overlay, setOverlay] = useState<"preview" | "help" | "history">();
  const toasts = useToasts();
  const [section, setSection] = useState<Section>();
  const [review, setReview] = useState<Previewed>();
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<GridHandle>(null);

  const shown = useQuery({
    queryKey: ["folder", folder],
    queryFn: ({ signal }) =>
      answer(api.folder.$get({ query: { path: folder as string } }, { init: { signal } })),
    enabled: folder !== undefined,
  });
  const stacks = useMemo(() => filtered(shown.data?.stacks ?? [], filter), [shown.data, filter]);
  const days = useMemo(() => byDay(stacks), [stacks]);
  const focused = stacks.find((s) => s.id === focus);
  /** Says what a write did, with Undo and the folders Lightroom should read again. */
  const written = (title: string, done: Written): void => {
    setSection(undefined);
    const lightroom = done.lightroom.map((d) => d.slice(d.lastIndexOf("/") + 1)).join(", ");
    toasts.push({
      text: `${title}: wrote ${done.written} ${done.written === 1 ? "file" : "files"}${done.failed.length ? `, ${done.failed.length} failed` : ""}.`,
      ...(lightroom ? { more: `In Lightroom, Read Metadata from Files in ${lightroom}.` } : {}),
      ...(done.failed.length ? { tone: "problem" as const } : {}),
      ...(done.log === undefined || "records" in done
        ? {}
        : {
            action: {
              label: "Undo",
              run: () => void undoNow(done.log as string),
            },
          }),
    });
  };
  /** Previews undoing a write, from its toast: the review shows what it would put back. */
  const undoNow = async (log: string): Promise<void> => {
    try {
      setReview(await answer(api.log[":id"].undo.$post({ param: { id: log } })));
    } catch (error) {
      toasts.push({ text: (error as Error).message, tone: "problem" });
    }
  };
  const picked = useMemo(
    () => (shown.data?.stacks ?? []).filter((s) => selected.has(s.id)),
    [shown.data, selected],
  );

  const pick = useCallback(
    (id: string, how: "one" | "toggle" | "range") => {
      setFocus(id);
      setSelected((was) => {
        if (how === "one") return new Set([id]);
        if (how === "toggle") {
          const next = new Set(was);
          if (!next.delete(id)) next.add(id);
          return next;
        }
        const ids = stacks.map((s) => s.id);
        const from = ids.indexOf(focus ?? id);
        const to = ids.indexOf(id);
        return new Set([...was, ...ids.slice(Math.min(from, to), Math.max(from, to) + 1)]);
      });
    },
    [stacks, focus],
  );

  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if (review || overlay === "history") return;
      if (e.key === "Escape") {
        if (overlay) setOverlay(undefined);
        else if (typing(e)) (e.target as HTMLElement).blur();
        else setSelected(new Set());
        return;
      }
      if (typing(e) || overlay === "help") return;
      if (ARROWS.has(e.key)) {
        e.preventDefault();
        const across = view === "grid" ? (grid.current?.columns() ?? 1) : 1;
        const id = moved(rowsOf(days, across), focus, e.key as Arrow);
        if (id === undefined) return;
        pick(id, e.shiftKey ? "range" : "one");
        grid.current?.reveal(id);
      } else if (e.key === " " && focused) {
        e.preventDefault();
        setOverlay((o) => (o === "preview" ? undefined : "preview"));
      } else if (e.key === "a" && (e.metaKey || e.ctrlKey) && focused) {
        e.preventDefault();
        const day = days.find((d) => d.stacks.includes(focused));
        setSelected(new Set(day?.stacks.map((s) => s.id)));
      } else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "?") setOverlay("help");
      else if (!e.metaKey && !e.ctrlKey && SECTION_KEYS[e.key.toLowerCase()])
        setSection(SECTION_KEYS[e.key.toLowerCase()]);
    };
    globalThis.addEventListener("keydown", keys);
    return () => globalThis.removeEventListener("keydown", keys);
  }, [days, focus, focused, overlay, pick, review, view]);

  return (
    <div className={`app${library.data?.dev ? " dev" : ""}`}>
      <TopBar
        filter={filter}
        onFilter={setFilter}
        view={view}
        onView={setView}
        dev={library.data?.dev === true}
        search={search}
        count={stacks.length}
        total={shown.data?.stacks.length ?? 0}
        selected={selected.size}
      />
      <Sidebar
        library={library.data}
        folder={folder}
        onFolder={(f) => {
          setFolder(f);
          setSelected(new Set());
          setFocus(undefined);
        }}
        item={filter.item}
        onItem={(item) => setFilter((f) => ({ ...f, item }))}
        view={shown.data}
        onPick={(file) => {
          const own = shown.data?.stacks.find((st) => st.files.some((f) => f.file === file));
          if (own) pick(own.id, "one");
        }}
      >
        <CloudPanel folder={folder} item={filter.item} onTell={toasts.push} />
        {folder !== undefined && <SheetsPanel folder={folder} onPreview={setReview} />}
        <FacesPanel onPreview={setReview} />
        <TagsPanel
          onPreview={setReview}
          onSearch={(words) => setFilter((f) => ({ ...f, words }))}
        />
      </Sidebar>
      <main className="middle">
        {folder === undefined ? (
          <Empty title="Pick a folder of the library.">
            Its pictures show here by day, with where each one goes.
          </Empty>
        ) : shown.isPending ? (
          <Skeleton />
        ) : shown.error ? (
          <Empty title="This folder can't be read.">{shown.error.message}</Empty>
        ) : stacks.length === 0 ? (
          <Empty title="Nothing here.">
            {shown.data.stacks.length
              ? "No picture matches the filters."
              : "This folder has no pictures."}
          </Empty>
        ) : view === "map" ? (
          <MapView
            folder={folder}
            stacks={stacks}
            picked={picked}
            focus={focus}
            guesses={guessedPlaces(review)}
            onPick={pick}
            onPreview={setReview}
          />
        ) : view === "timeline" ? (
          <TimelineView
            stacks={stacks}
            all={shown.data.stacks}
            selected={selected}
            onPick={pick}
            onPreview={setReview}
          />
        ) : (
          <Grid
            ref={grid}
            days={days}
            view={view}
            selected={selected}
            focus={focus}
            onPick={pick}
            onOpen={() => setOverlay("preview")}
          />
        )}
      </main>
      <Inspector
        stack={focused}
        section={section}
        onSection={setSection}
        picked={picked}
        all={shown.data?.stacks ?? []}
        onPreview={setReview}
      />
      <JobTray jobs={jobs} onHistory={() => setOverlay("history")} />
      {overlay === "preview" && focused && (
        <Preview stack={focused} onClose={() => setOverlay(undefined)} />
      )}
      {overlay === "help" && <Help onClose={() => setOverlay(undefined)} />}
      {overlay === "history" && (
        <History
          onClose={() => setOverlay(undefined)}
          onPreview={(preview) => {
            setOverlay(undefined);
            setReview(preview);
          }}
        />
      )}
      {review && (
        <Review
          key={review.id}
          preview={review}
          onClose={() => setReview(undefined)}
          onWritten={written}
        />
      )}
      <Toasts toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
};
