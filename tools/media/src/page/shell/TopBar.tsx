// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import mark from "../../../../../apps/web/src/assets/mark/mark.svg";
import { useMode, useSetDev } from "../api.ts";
import { ToolsMenu } from "../tools/index.tsx";

/** The top bar: the lockup, the Tools menu, the dev switch and the shortcuts. */
export const TopBar = (props: { readonly onHelp: () => void }) => {
  const mode = useMode();
  const dev = useSetDev();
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
