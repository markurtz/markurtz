// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { answer, api, type Previewed } from "./api.ts";
import { dayText } from "./model.ts";
import { Drawer, Empty } from "./shared/Overlays.tsx";

/** A number as two digits. */
const two = (n: number): string => String(n).padStart(2, "0");

/** A time's day where the page is, as `YYYY-MM-DD`. */
const localDay = (at: string): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

/** A write's time of day, such as "4:05 PM". */
const timeOf = (at: string): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * Every write to the library's files, newest first, by day: what it was, how many files, and Undo
 * for those not undone yet, which previews putting them back.
 */
export const History = (props: {
  readonly onClose: () => void;
  /** Opens the review of an undo. */
  readonly onPreview: (preview: Previewed) => void;
}) => {
  const log = useQuery({ queryKey: ["log"], queryFn: () => answer(api.log.$get()) });
  const undo = useMutation({
    mutationFn: (id: string) => answer(api.log[":id"].undo.$post({ param: { id } })),
    onSuccess: props.onPreview,
  });
  const days = new Map<string, NonNullable<typeof log.data>>();
  for (const e of log.data ?? []) {
    const day = localDay(e.at);
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return (
    <Drawer label="History" onClose={props.onClose}>
      {log.isPending && <p className="muted">Reading the history…</p>}
      {log.error && <p className="problem">{log.error.message}</p>}
      {log.data?.length === 0 && (
        <Empty title="No changes yet">Every write to your files shows here, to undo.</Empty>
      )}
      {undo.error && <p className="problem">{undo.error.message}</p>}
      {[...days].map(([day, entries]) => (
        <section key={day}>
          <h3>{dayText(day)}</h3>
          <ol className="history">
            {entries.map((e) => (
              <li key={e.id} data-undone={e.undoneBy !== undefined || undefined}>
                <div>
                  <strong>{e.title}</strong>
                  <small>
                    {timeOf(e.at)} · {e.files} {e.files === 1 ? "file" : "files"}
                    {e.undoneBy !== undefined && " · undone"}
                    {e.records && " · changed the records too, so no undo here"}
                  </small>
                </div>
                {e.undoneBy === undefined && !e.records && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={undo.isPending}
                    onClick={() => undo.mutate(e.id)}
                  >
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Drawer>
  );
};
