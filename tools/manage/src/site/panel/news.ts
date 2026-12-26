// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The tool's news, on one event stream for the whole panel: each job's steps, a library folder
 * whose files changed, and a folder gone or back. Every part that wants news hears it here, so a
 * page opens one stream however many parts listen; the stream opens with the first and closes
 * with the last.
 *
 * @module
 */

import { MANAGE_API } from "./api.ts";

/**
 * What the stream says: `open` as it (re)connects (and to a part that starts listening while it
 * is connected), then each piece of news by its type.
 */
export type NewsType = "open" | "job" | "changed" | "library";

/** Hears one kind of news, with what came with it (nothing for `open`). */
type Heard = (data: unknown) => void;

const heard = new Map<NewsType, Set<Heard>>();
let stream: EventSource | undefined;
/** Whether the stream is connected now: a part that starts listening then is told at once. */
let connected = false;

const open = (): EventSource => {
  const events = new EventSource(`${MANAGE_API}/events`);
  for (const type of ["open", "job", "changed", "library"] as const)
    events.addEventListener(type, (e) => {
      if (type === "open") connected = true;
      const data = (e as MessageEvent).data as string | undefined;
      let said: unknown;
      try {
        said = data ? JSON.parse(data) : undefined;
      } catch {
        // News that can't be read is dropped: the next of its kind, or a reconnect, catches up.
        return;
      }
      for (const h of heard.get(type) ?? []) h(said);
    });
  events.addEventListener("error", () => {
    connected = false;
  });
  return events;
};

/**
 * Hears one kind of news while the part wants it.
 *
 * @returns Stops hearing; the stream closes once no part listens.
 */
export const hearNews = (type: NewsType, h: Heard): (() => void) => {
  // A page with no event stream (a test's) hears nothing.
  if (typeof EventSource === "undefined") return () => undefined;
  heard.set(type, (heard.get(type) ?? new Set()).add(h));
  stream ??= open();
  // The stream another part opened earlier says `open` no more: this one hears it now, so what
  // it reads on each connect is read.
  if (type === "open" && connected)
    queueMicrotask(() => {
      if (connected && heard.get(type)?.has(h)) h(undefined);
    });
  return () => {
    heard.get(type)?.delete(h);
    if ([...heard.values()].some((s) => s.size > 0)) return;
    stream?.close();
    stream = undefined;
    connected = false;
  };
};
