// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useEffectEvent } from "react";
import { answer, api } from "../api.ts";
import { refersTo, refOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { done } from "./model.ts";

/**
 * The cloud edits waiting to be written back into an album's files. An edit stays on the list,
 * so Sync keeps holding its picture, until the files hold its facts (the review wrote it) or it
 * is dropped from the collected changes (the files' value stands: see useDropChange);
 * never when only offered.
 */
export const useWaiting = () => {
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const queries = useQueryClient();
  const waiting = useQuery({
    queryKey: ["waiting", album],
    queryFn: () => answer(api["cloud-edit"].waiting.$get({ query: { album: album as string } })),
    enabled: album !== undefined,
  });
  // Each edit whose picture's folder is here, as a change to that picture's files.
  const found = (waiting.data ?? []).flatMap((c) => {
    const ref = c.targets[0]?.ref;
    const p = media.data?.pictures.find((x) => x.where === "both" && ref && refersTo(ref, x));
    return p
      ? [{ change: { ...c, targets: c.targets.map((t) => ({ ...t, ref: refOf(p) })) }, p }]
      : [];
  });
  const written = found.filter((f) => done(f.change, f.p)).map((f) => f.change.id);
  const drop = useMutation({
    mutationFn: (ids: readonly string[]) =>
      answer(
        api["cloud-edit"].waiting.drop.$post({
          json: { album: album as string, ids: [...ids] },
        }),
      ),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ["waiting"] }),
  });
  // The ids as one value, to compare lists by; the list itself is what is sent.
  const key = JSON.stringify(written);
  const { mutate, isPending } = drop;
  // Once the files hold an edit, it waits no more. A drop that failed isn't tried again for the
  // same edits: its error shows, and the next change to the list tries again.
  const failedFor = drop.isError ? JSON.stringify(drop.variables) : undefined;
  const send = useEffectEvent((now: string, busy: boolean, failed: string | undefined) => {
    if (!written.length || busy || failed === now) return;
    mutate(written);
  });
  useEffect(() => send(key, isPending, failedFor), [key, isPending, failedFor]);
  return {
    waiting,
    /** The edits whose folder is here, not yet in the files. */
    here: found.filter((f) => !written.includes(f.change.id)).map((f) => f.change),
    /** How many wait for their folder. */
    away: (waiting.data?.length ?? 0) - found.length,
    error: drop.error,
  };
};

/** The site edits waiting, as the one watcher sees them. */
export const Waiting = createContext<ReturnType<typeof useWaiting> | undefined>(undefined);

/** The site edits waiting, from the one watcher the window keeps. */
export const useWaitingEdits = (): ReturnType<typeof useWaiting> =>
  useContext(Waiting) as ReturnType<typeof useWaiting>;
