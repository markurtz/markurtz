// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useQueryClient } from "@tanstack/react-query";
import { answer, api, type Picture } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { nameOf, useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Listed, useAsked } from "./Confirm.tsx";

/** What the page asks to arrange: one of these at a time. */
type Arrange =
  | { readonly cover: string }
  | { readonly order: string[] }
  | { readonly draft: { readonly entries: string[]; readonly draft: boolean } }
  | { readonly remove: string[] };

/**
 * What can be done to pictures in the cloud with no folder here: make one the cover, put them
 * first or last, take them off the site or put them back, or take them out of the album. Each is
 * previewed, and runs once confirmed; the record changes here, to commit. The selection bar and
 * the selection panel show these for the pictures picked.
 */
export const PictureActions = (props: { readonly pictures: readonly Picture[] }) => {
  const [album] = useStore((s) => s.album);
  const media = useMedia();
  const { tell } = useShell();
  const queries = useQueryClient();
  const job = useAsked((text) => {
    void queries.invalidateQueries({
      predicate: (q) =>
        ["albums", "album", "album-media", "history"].includes(String(q.queryKey[0])),
    });
    tell({ text });
  });
  const own = props.pictures.filter((p) => p.cloud?.ref.album === album);
  if (album === undefined || !own.length) return null;
  const gallery = album.startsWith("studio/clients/");
  const entries = own.map((p) => (p.cloud as NonNullable<Picture["cloud"]>).ref.entry);
  /** Every cloud entry of the album in its order now, with these moved to one end. */
  const moved = (first: boolean): string[] => {
    const all = (media.data?.pictures ?? []).flatMap((p) =>
      p.cloud?.ref.album === album ? [p.cloud.ref.entry] : [],
    );
    const rest = all.filter((e) => !entries.includes(e));
    return first ? [...entries, ...rest] : [...rest, ...entries];
  };
  const arrange = (asked: Arrange, label: string, done: string, danger = false) =>
    job.ask(async () => {
      const kept = await answer(
        api["cloud-edit"].arrange.$post({ json: { album, ...asked } as never }),
      );
      return {
        body: <Listed title={kept.title} items={kept.notes} />,
        label,
        danger,
        run: () => answer(api["cloud-edit"][":id"].run.$post({ param: { id: kept.id } })),
        done,
      };
    });
  const drafts = own.filter((p) => p.cloud?.draft).length;
  const names = own.map((p) => (gallery ? (p.cloud?.name as string) : String(p.cloud?.ref.entry)));
  return (
    <div className="picture-actions">
      {!gallery && (
        <>
          {own.length === 1 && (
            <button
              type="button"
              className="btn btn--sm"
              disabled={job.busy}
              onClick={() => arrange({ cover: entries[0] as string }, "Set the cover", "Cover set")}
            >
              Make it the cover
            </button>
          )}
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() => arrange({ order: moved(true) }, "Put them first", "Order set")}
          >
            Put first
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() => arrange({ order: moved(false) }, "Put them last", "Order set")}
          >
            Put last
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() =>
              arrange(
                { draft: { entries, draft: drafts < own.length } },
                drafts < own.length ? "Make drafts" : "Put live",
                drafts < own.length ? "Off the site" : "Live",
              )
            }
          >
            {drafts < own.length ? "Make drafts" : "Put live"}
          </button>
        </>
      )}
      <button
        type="button"
        className="btn btn--sm"
        disabled={job.busy}
        onClick={() =>
          arrange(
            { remove: names },
            `Remove ${own.length === 1 ? nameOf(own[0] as Picture) : `${own.length} pictures`}`,
            "Removed",
            true,
          )
        }
      >
        Remove from the album
      </button>
      {job.view}
    </div>
  );
};
