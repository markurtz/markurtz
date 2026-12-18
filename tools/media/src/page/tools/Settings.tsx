// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { answer, api, useMode } from "../api.ts";
import { useLocal } from "../album/local.ts";
import { lastName } from "../model.ts";

/**
 * The Settings drawer: the Google Maps Timeline exports places are read from, and whether jobs
 * write to the dev host or production. Each change is written to the
 * local settings at once, refused if they changed since they were read.
 */
export const SettingsTool = () => {
  const queries = useQueryClient();
  const { read: local, save } = useLocal();
  const mode = useMode();
  const [timeline, setTimeline] = useState("");
  const dev = useMutation({
    mutationFn: (on: boolean) => answer(api.dev.$put({ json: { dev: on } })),
    onSuccess: (now) => {
      queries.setQueryData(["mode"], now);
      void queries.invalidateQueries({
        predicate: (q) =>
          ["albums", "album", "album-media", "items"].includes(String(q.queryKey[0])),
      });
    },
  });
  const now = local.data?.local;
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const path = timeline.trim();
    if (path)
      save.mutate((was) => ({ ...was, timeline: [...was.timeline, path] }), {
        onSuccess: () => setTimeline(""),
      });
  };
  const remove = (path: string): void => {
    save.mutate((was) => ({ ...was, timeline: was.timeline.filter((p) => p !== path) }));
  };
  return (
    <div className="settings">
      {local.isPending && <p className="muted">Reading the settings…</p>}
      {local.error && <p className="problem">{local.error.message}</p>}
      {now && (
        <>
          <section>
            <h3>Timeline files</h3>
            <p className="muted">Google Maps Timeline exports, read for places.</p>
            <ul>
              {now.timeline.map((f) => (
                <li key={f} title={f}>
                  {lastName(f)}
                  <button
                    type="button"
                    className="link"
                    aria-label={`Take out ${f}`}
                    onClick={() => remove(f)}
                  >
                    Take out
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={add}>
              <input
                aria-label="Timeline file"
                placeholder="~/Downloads/Timeline.json"
                value={timeline}
                onChange={(e) => setTimeline(e.target.value)}
              />
              <button type="submit" className="btn btn--sm">
                Add
              </button>
            </form>
          </section>
        </>
      )}
      {save.error && <p className="callout problem">{save.error.message}</p>}
      <section>
        <h3>Where jobs write</h3>
        <label>
          <input
            type="radio"
            name="host"
            checked={mode.data?.dev !== true}
            disabled={dev.isPending}
            onChange={() => dev.mutate(false)}
          />
          Production
        </label>
        <label>
          <input
            type="radio"
            name="host"
            checked={mode.data?.dev === true}
            disabled={dev.isPending}
            onChange={() => dev.mutate(true)}
          />
          Dev
        </label>
      </section>
    </div>
  );
};
