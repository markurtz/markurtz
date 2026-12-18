// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Tools menu in the top bar, each tool a side drawer: Tags (the library's tag tree), People
 * and releases, Faces, Host upkeep and Settings.
 *
 * @module
 */

import { useState } from "react";
import { useShell } from "../shell/context.ts";
import { Drawer } from "../shared/Overlays.tsx";
import { FacesTool } from "./Faces.tsx";
import { HostsTool } from "./Hosts.tsx";
import { SettingsTool } from "./Settings.tsx";
import { PeopleTool, TagsTool } from "./Tags.tsx";
import "./tools.css";

export { PictureActions } from "./PictureActions.tsx";

/** The tools, in the menu's order, with their names. */
const TOOLS = [
  ["tags", "Tags"],
  ["people", "People and releases"],
  ["faces", "Faces"],
  ["hosts", "Host upkeep"],
  ["settings", "Settings"],
] as const;

/** One tool. */
type Tool = (typeof TOOLS)[number][0];

export const ToolsMenu = () => {
  const [open, setOpen] = useState<Tool>();
  const [menu, setMenu] = useState(false);
  const { review } = useShell();
  const close = (): void => setOpen(undefined);
  /** Opens a previewed write in the review, closing the drawer it came from. */
  const toReview: typeof review = (preview) => {
    close();
    review(preview);
  };
  const name = TOOLS.find(([id]) => id === open)?.[1] as string;
  return (
    <div className="tools-menu">
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
      >
        Tools
      </button>
      {menu && (
        <ul role="menu" aria-label="Tools">
          {TOOLS.map(([id, label]) => (
            <li key={id}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  setOpen(id);
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open !== undefined && (
        <Drawer label={name} onClose={close}>
          {open === "tags" && <TagsTool onPreview={toReview} />}
          {open === "people" && <PeopleTool />}
          {open === "faces" && <FacesTool onPreview={toReview} />}
          {open === "hosts" && <HostsTool />}
          {open === "settings" && <SettingsTool />}
        </Drawer>
      )}
    </div>
  );
};
