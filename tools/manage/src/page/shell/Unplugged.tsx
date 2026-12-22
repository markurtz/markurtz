// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The banner while the folder settings in .env wait to move: a library folder wasn't plugged in
 * at the first launch. It names the folders, and the folder settings stay locked until they are
 * back (the move then runs from here) or the person moves without them.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { answer, api } from "../api.ts";
import { useShell } from "./context.ts";

/** How often the banner looks for the folders coming back, in ms. */
export const LOOK_MS = 5000;

export const Unplugged = () => {
  const { tell } = useShell();
  const queries = useQueryClient();
  const [sure, setSure] = useState(false);
  const read = useQuery({
    queryKey: ["local"],
    queryFn: () => answer(api.local.$get()),
    refetchInterval: (q) => (q.state.data?.waits ? LOOK_MS : false),
  });
  const move = useMutation({
    mutationFn: (without: boolean) => answer(api.local.move.$post({ json: { without } })),
    onSuccess: (done) => {
      setSure(false);
      void queries.invalidateQueries();
      tell({
        text: "Moved the folder settings from .env.",
        ...(done.dropped.length
          ? { more: `${done.dropped.length} not kept whole: see the album overview.` }
          : {}),
      });
    },
    onError: (error) => tell({ text: error.message, tone: "problem" }),
  });
  const waits = read.data?.waits;
  if (!waits) return null;
  return (
    <section className="callout warn unplugged" aria-label="Old folder settings" aria-live="polite">
      {waits.length ? (
        <>
          <p>
            The folder settings in .env move once every library folder is here, and folder settings
            are locked until then. Plug in:
          </p>
          <ul>
            {waits.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>Every library folder is here now: the folder settings in .env can move.</p>
      )}
      <div className="actions">
        {!waits.length && (
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={move.isPending}
            onClick={() => move.mutate(false)}
          >
            Move them now
          </button>
        )}
        {waits.length > 0 && !sure && (
          <button type="button" className="btn btn--sm" onClick={() => setSure(true)}>
            Move without them…
          </button>
        )}
        {waits.length > 0 && sure && (
          <>
            <span>The settings in those folders won&apos;t be moved.</span>
            <button
              type="button"
              className="btn btn--sm btn--danger"
              disabled={move.isPending}
              onClick={() => move.mutate(true)}
            >
              Move without them
            </button>
            <button type="button" className="btn btn--sm" onClick={() => setSure(false)}>
              Cancel
            </button>
          </>
        )}
      </div>
    </section>
  );
};
