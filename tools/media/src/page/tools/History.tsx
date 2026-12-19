// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQuery } from "@tanstack/react-query";
import { answer, api, type CloudPreview, type HistoryEntry, type Previewed } from "../api.ts";
import { dayText } from "../model.ts";
import { useAlbum } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Truncate } from "../shared/Tip.tsx";

/** A number as two digits. */
const two = (n: number): string => String(n).padStart(2, "0");

/** A time's day where the page is, as `YYYY-MM-DD`. */
const localDay = (at: string): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

/** A save's time of day, such as "4:05 PM". */
const timeOf = (at: string): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** The facts a save can change, by the name History gives them: places and times go as one. */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  alt: "Alt text",
  title: "Title",
  headline: "Short title",
  caption: "Caption",
  creator: "Creator",
  credit: "Credit",
  copyright: "Copyright",
  taken: "Capture time",
  zone: "Time zone",
  lat: "Place",
  lon: "Place",
  town: "Place",
  state: "Place",
  country: "Place",
  countryCode: "Place",
  who: "Tags",
  what: "Tags",
  scene: "Tags",
  keywords: "Tags",
  rating: "Rating",
  release: "Release",
  label: "Color label",
};

/** What a save changed, such as "Alt text, place"; none when it doesn't say. */
export const fieldsText = (fields: readonly string[]): string => {
  const words = [...new Set(fields.map((f) => FIELD_WORDS[f] ?? f))];
  return words.map((w, i) => (i ? w.toLowerCase() : w)).join(", ");
};

/** How many it changed, and where. */
const countOf = (e: HistoryEntry): string => {
  const n = e.files;
  if (e.kind === "sync") return `${n} ${n === 1 ? "file" : "files"} synced`;
  if (e.kind === "cloud") return `${n} ${n === 1 ? "picture" : "pictures"} on the site`;
  return `${n} ${n === 1 ? "file" : "files"}`;
};

/** An entry's second line: when, what it changed, how many, and whether it was undone. */
export const detailOf = (e: HistoryEntry): string =>
  [
    timeOf(e.at),
    fieldsText(e.fields),
    countOf(e),
    e.undoneBy !== undefined && "Undone",
    e.records && "Also changed the site's records, so it can't be undone here",
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * History: each save and sync of the album open, newest first, by day, with Undo for those that
 * can be put back. Undo opens a preview first: of the files in the review, of site edits in the
 * site's.
 */
export const HistoryList = (props: {
  readonly onFiles: (preview: Previewed) => void;
  readonly onCloud: (preview: CloudPreview) => void;
}) => {
  const [album] = useStore((s) => s.album);
  const title = useAlbum().data?.title;
  const log = useQuery({
    queryKey: ["history", album],
    queryFn: () => answer(api.history.$get({ query: { album: album as string } })),
    enabled: album !== undefined,
  });
  const undo = useMutation({
    mutationFn: async (e: HistoryEntry) =>
      e.kind === "cloud"
        ? { cloud: await answer(api["cloud-edit"].undo[":log"].$post({ param: { log: e.id } })) }
        : { files: await answer(api.log[":id"].undo.$post({ param: { id: e.id } })) },
    onSuccess: (got) => {
      if (got.cloud) props.onCloud(got.cloud);
      if (got.files) props.onFiles(got.files);
    },
  });
  const days = new Map<string, HistoryEntry[]>();
  for (const e of log.data ?? []) {
    const day = localDay(e.at);
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  if (album === undefined)
    return <p className="muted">Choose an album to see its saves and syncs.</p>;
  return (
    <div className="history-list">
      {title !== undefined && <Truncate className="history-album" text={title} />}
      <p className="muted">
        Saves and syncs of this album, newest first. Undo shows what it would put back before
        anything changes.
      </p>
      {log.isPending && <p className="muted">Reading the history…</p>}
      {log.error && <p className="problem">{log.error.message}</p>}
      {log.data?.length === 0 && (
        <p className="muted">Nothing yet. Each save and sync of this album shows here.</p>
      )}
      {undo.error && <p className="callout problem">{undo.error.message}</p>}
      {[...days].map(([day, entries]) => (
        <section key={day} aria-label={dayText(day)}>
          <h3>{dayText(day)}</h3>
          <ol className="history">
            {entries.map((e) => (
              <li key={e.id} data-undone={e.undoneBy !== undefined || undefined}>
                <div className="history-entry">
                  <strong>{e.title}</strong>
                  <small>{detailOf(e)}</small>
                </div>
                {e.undoable && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-label={`Undo ${e.title}`}
                    disabled={undo.isPending}
                    onClick={() => undo.mutate(e)}
                  >
                    Undo…
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
};
