// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The open album's page and the edits waiting for it: read from the app, laid one over the other
 * for the preview, and changed an edit at a time. Each edit is kept on this computer at once, and
 * waits there until the next Sync writes the page.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { answer, api } from "../../api.ts";
import {
  applyEdit,
  EMPTY,
  type PageDraft,
  type PageEdit,
  replay,
  type Replayed,
} from "../../../app/page/edits.ts";
import type { DraftBody, PageState } from "../../../app/page/routes.ts";
import { useShell } from "../../shell/context.ts";
import { useStore } from "../../store/store.ts";

export type { PageState };

/** The open album's page, its waiting edits, and the ways to change them. */
export interface PageDoc {
  readonly state: PageState | undefined;
  readonly error: Error | null;
  /** The page as the edits leave it, and the edits that no longer fit it. */
  readonly now: Replayed;
  /** The edits waiting, oldest first. */
  readonly edits: readonly PageEdit[];
  /** Whether the page's file changed since the edits were made. */
  readonly stale: boolean;
  /** Whether the page can be edited here: it has a page document that reads. */
  readonly editable: boolean;
  /**
   * Makes an edit, or a few as one step: kept at once, written at the next Sync. False when one
   * doesn't fit the page, and then none is made.
   */
  readonly edit: (...edit: PageEdit[]) => boolean;
  /** Takes the last step back: its edit, or the few made as one. */
  readonly undo: () => void;
  /** Drops every edit waiting. */
  readonly discard: () => void;
  /** Lays the edits over the page as it is now, dropping those that no longer fit. */
  readonly rebase: () => void;
}

/** How an album's page and its waiting edits are read: one query, wherever it is asked for. */
const pageQuery = (album: string | undefined) => ({
  queryKey: ["page", album],
  queryFn: () => answer(api.page.$get({ query: { id: album as string } })),
  enabled: album !== undefined,
});

/** How many page edits wait for an album's next Sync. */
export const usePageEdits = (album: string | undefined): number =>
  useQuery(pageQuery(album)).data?.draft?.edits.length ?? 0;

/** The open album's page document and its waiting edits. */
export const usePageDoc = (): PageDoc => {
  const [album] = useStore((s) => s.album);
  const { tell } = useShell();
  const queries = useQueryClient();
  const key = ["page", album];
  const query = useQuery(pageQuery(album));
  const keep = useMutation({
    mutationFn: (draft: PageDraft | null) =>
      answer(
        api.page.draft.$put({ json: { album: album as string, draft: draft as DraftBody | null } }),
      ),
    onMutate: (draft) => {
      const was = queries.getQueryData<PageState>(key);
      if (was) {
        const { draft: _d, ...rest } = was;
        queries.setQueryData<PageState>(key, draft ? { ...rest, draft } : rest);
      }
      return was;
    },
    onSuccess: (state) => queries.setQueryData(key, state),
    onError: (error, _draft, was) => {
      queries.setQueryData(key, was);
      tell({ text: `The page edit wasn't kept: ${error.message}`, tone: "problem" });
    },
  });
  const state = query.data;
  const page = state?.page;
  const edits = useMemo(() => state?.draft?.edits ?? [], [state]);
  const now = useMemo(() => replay(page?.layout ?? EMPTY, edits), [page, edits]);
  const save = (next: readonly PageEdit[], base = state?.draft?.base ?? page?.stamp): void =>
    keep.mutate(next.length ? { base: base as string, edits: [...next] } : null);
  const edit = (...more: PageEdit[]): boolean => {
    let layout = now.layout;
    for (const e of more)
      try {
        layout = applyEdit(layout, e);
      } catch (error) {
        tell({ text: `${e.title}: ${(error as Error).message}`, tone: "problem" });
        return false;
      }
    save([...edits, ...more]);
    return true;
  };
  return {
    state,
    error: query.error,
    now,
    edits,
    stale: state?.draft !== undefined && state.draft.base !== page?.stamp,
    editable: page?.kind === "page" && page.problems.length === 0,
    edit,
    // A step made of a few edits shares its title: it goes back whole.
    undo: () => {
      let kept = edits.length - 1;
      while (kept > 0 && edits[kept - 1]?.title === edits.at(-1)?.title) kept--;
      save(edits.slice(0, kept));
    },
    discard: () => save([]),
    rebase: () => {
      const fits = edits.filter((e) => !now.skipped.some((s) => s.edit === e));
      save(fits, page?.stamp);
    },
  };
};
