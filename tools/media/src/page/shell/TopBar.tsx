// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { useMutation, useQueryClient } from "@tanstack/react-query";
import mark from "../../../../../apps/web/src/assets/mark/mark.svg";
import { answer, api, useMode } from "../api.ts";
import { ToolsMenu } from "../tools/index.tsx";

/** The top bar: the lockup, the Tools menu, the dev switch and the shortcuts. */
export const TopBar = (props: { readonly onHelp: () => void }) => {
  const queries = useQueryClient();
  const mode = useMode();
  const dev = useMutation({
    mutationFn: (on: boolean) => answer(api.dev.$put({ json: { dev: on } })),
    onSuccess: (now) => {
      queries.setQueryData(["mode"], now);
      // Client galleries live in each host's own bucket.
      void queries.invalidateQueries({
        predicate: (q) =>
          ["albums", "album", "album-media", "items"].includes(String(q.queryKey[0])),
      });
    },
  });
  return (
    <header className="top">
      <span className="lockup">
        <img className="mk" src={mark} width="28" height="28" alt="" />
        <span className="vh">markurtz media</span>
        <span aria-hidden="true">
          mar<span className="lockup-k">k</span>urtz <span className="lockup-app">media</span>
        </span>
      </span>
      <span className="top-end">
        <ToolsMenu />
        <label className="dev-switch">
          <input
            type="checkbox"
            checked={mode.data?.dev === true}
            disabled={dev.isPending}
            onChange={(e) => dev.mutate(e.target.checked)}
          />
          Dev
        </label>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          aria-label="Shortcuts"
          onClick={props.onHelp}
        >
          ?
        </button>
      </span>
    </header>
  );
};
