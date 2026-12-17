// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page's side of the API: a typed client, and the news stream that keeps the page current.
 *
 * @module
 */

import { useQueryClient } from "@tanstack/react-query";
import { hc } from "hono/client";
import { useEffect, useState } from "react";
import type { JobView, News } from "../app/jobs.ts";
import type { Api } from "../app/server.ts";
import type { Size } from "../app/thumbs.ts";

export type { Previewed, Written } from "../app/edits.ts";
export type { Face, LibraryTags, Person, TagCount } from "../app/tags.ts";
export type { FolderView, Stack } from "../app/scan.ts";
export type { Standing, Status, Group } from "../app/status.ts";
export type { JobView };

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

/** Whether a changed folder is in a folder shown (the shown folder reads every folder beneath). */
const within = (changed: string, shown: string): boolean =>
  changed === shown || changed.startsWith(`${shown}/`);

/**
 * Listens to the server's news: keeps the job tray, and rereads folders that change. A folder
 * still being read when it changes again is read again once that read ends, never stopped and
 * started over: a folder that keeps changing (Lightroom saving to its files) still gets shown.
 */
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
      else if (news.type === "library")
        void queries.invalidateQueries({
          predicate: (q) => q.queryKey[0] === "library" || q.queryKey[0] === "tree",
        });
      else {
        void queries.invalidateQueries({ queryKey: ["tree"] });
        for (const q of queries.getQueryCache().findAll({ queryKey: ["folder"] }))
          if (within(news.folder, String(q.queryKey[1])))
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
