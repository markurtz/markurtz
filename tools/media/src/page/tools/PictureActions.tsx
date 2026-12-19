// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { answer, api, type Picture, useReread } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { nameOf } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Host } from "../sync/jobs.tsx";
import { Listed, useAsked } from "./Confirm.tsx";

/** What the page asks to arrange: one of these at a time. */
type Arrange =
  | { readonly cover: string }
  | { readonly move: { readonly entries: string[]; readonly to: "first" | "last" } }
  | { readonly draft: { readonly entries: string[]; readonly draft: boolean } }
  | { readonly remove: string[]; readonly names?: string[] };

/**
 * What can be done to pictures in the cloud with no folder here: make one the cover, put them
 * first or last, take them off the site or put them back, or take them out of the album. Each is
 * previewed, and runs once confirmed; the record changes here, to commit. The selection panel's
 * Cloud section shows these for the pictures picked. Putting first or last keeps the rest in the
 * order the site shows them.
 */
export const PictureActions = (props: { readonly pictures: readonly Picture[] }) => {
  const [album] = useStore((s) => s.album);
  const { tell } = useShell();
  const reread = useReread("cloud");
  const job = useAsked((text) => {
    reread();
    tell({ text });
  });
  const own = props.pictures.filter((p) => p.cloud?.ref.album === album);
  if (album === undefined || !own.length) return null;
  const gallery = album.startsWith("studio/clients/");
  const entries = own.map((p) => (p.cloud as NonNullable<Picture["cloud"]>).ref.entry);
  const arrange = (asked: Arrange, label: string, done: string, danger = false) =>
    job.ask(async () => {
      const kept = await answer(
        api["cloud-edit"].arrange.$post({ json: { album, ...asked } as never }),
      );
      return {
        body: (
          <>
            <p>
              On <Host dev={kept.dev} />
            </p>
            <Listed title={kept.title} items={kept.notes} />
          </>
        ),
        label,
        danger,
        run: () => answer(api["cloud-edit"][":id"].run.$post({ param: { id: kept.id } })),
        done,
      };
    });
  const drafts = own.filter((p) => p.cloud?.draft).length;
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
            onClick={() =>
              arrange({ move: { entries, to: "first" } }, "Put them first", "Order set")
            }
          >
            Put first
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={job.busy}
            onClick={() => arrange({ move: { entries, to: "last" } }, "Put them last", "Order set")}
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
            { remove: entries, names: own.map(nameOf) } as Arrange,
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
