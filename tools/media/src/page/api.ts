// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's side of the API: a typed client, and the news stream that keeps the page current.
 *
 * @module
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hc } from "hono/client";
import { useEffect, useState } from "react";
import type { JobView, News } from "../app/jobs.ts";
import type { Api } from "../app/server.ts";
import type { CloudRef } from "../app/albums/types.ts";
import type { Size } from "../app/thumbs.ts";

export type { Previewed, Written } from "../app/edits.ts";
export type { Face, LibraryTags, Person, TagCount } from "../app/tags.ts";
export type { FolderView, Stack } from "../app/scan.ts";
export type { Standing, Status, Group } from "../app/status.ts";
export type { JobView };
export type {
  Album,
  AlbumFolder,
  AlbumId,
  AlbumMedia,
  AlbumRow,
  Change,
  CloudEntry,
  FactValue,
  PictureRef,
  CloudRef,
  Mark,
  Picture,
  SectionId,
  Where,
} from "../app/albums/types.ts";
export type { Local } from "../app/albums/local.ts";
export type { AlbumSync, SyncLine } from "../app/sync/plan.ts";
export type { CloudPreview, HistoryEntry } from "../app/cloud-edit/routes.ts";
export type { Collected, KeptMark, Stamped, Verdict } from "../app/changes/types.ts";
export { SECTIONS } from "../app/albums/types.ts";

/** The API, typed from the server's routes. */
export const api = hc<Api>("/api");

/** A call's answer, or its error as an Error. */
export const answer = async <T>(
  call: Promise<{ ok: boolean; json: () => Promise<T> }>,
): Promise<T> => {
  const res = await call;
  const body = await res.json();
  if (!res.ok) throw new Error((body as { error?: string }).error ?? "the media app failed");
  return body;
};

/** Where a file's thumbnail or preview is. */
export const thumbUrl = (file: string, size: Size): string =>
  `/api/thumb?${new URLSearchParams({ file, size })}`;

/** Where a local film plays from, a part at a time. */
export const filmUrl = (file: string): string => `/api/film?${new URLSearchParams({ file })}`;

/** Where a picture only the cloud has keeps its thumbnail. */
export const cloudThumbUrl = (ref: CloudRef): string =>
  `/api/albums/thumb?${new URLSearchParams({ album: ref.album, entry: ref.entry })}`;

/**
 * Listens to the server's news: keeps the job list, and rereads albums when their folders or the
 * local settings change. An album still being read when a folder changes again is read again once
 * that read ends, never stopped and started over: a folder that keeps changing (Lightroom saving
 * to its files) still gets shown.
 */
/** Whether the app writes to the dev host: the top bar's switch, and the window's amber. */
export const useMode = () =>
  useQuery({ queryKey: ["mode"], queryFn: () => answer(api.mode.$get()) });

export const useNews = (): readonly JobView[] => {
  const queries = useQueryClient();
  const [jobs, setJobs] = useState<readonly JobView[]>([]);
  useEffect(() => {
    void answer(api.jobs.$get()).then(setJobs);
    /** Folder reads that heard a change while they ran, by their query's hash. */
    const late = new Set<string>();
    const unwatch = queries.getQueryCache().subscribe((event) => {
      const { query } = event;
      if (query.state.fetchStatus === "fetching" || !late.delete(query.queryHash)) return;
      void queries.invalidateQueries({ queryKey: query.queryKey, exact: true });
    });
    const events = new EventSource("/api/events");
    const hear = (e: MessageEvent<string>): void => {
      const news = JSON.parse(e.data) as News;
      if (news.type === "job")
        setJobs((all) => [news.job, ...all.filter((j) => j.id !== news.job.id)].slice(0, 20));
      else {
        void queries.invalidateQueries({
          predicate: (q) => ["albums", "album", "local"].includes(String(q.queryKey[0])),
        });
        for (const q of queries.getQueryCache().findAll({ queryKey: ["album-media"] }))
          if (q.state.fetchStatus === "fetching") late.add(q.queryHash);
          else void queries.invalidateQueries({ queryKey: q.queryKey, exact: true });
      }
    };
    events.addEventListener("job", hear);
    events.addEventListener("changed", hear);
    events.addEventListener("library", hear);
    return () => {
      events.close();
      unwatch();
    };
  }, [queries]);
  return jobs;
};
