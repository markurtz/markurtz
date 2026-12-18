// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Tools menu in the top bar, each tool a side drawer: Tags, Faces, Sheets (for the album's
 * first folder here) and the hosts' upkeep.
 *
 * @module
 */

import { useState } from "react";
import { HostDrawer } from "../Cloud.tsx";
import { FacesPanel } from "../FacesPanel.tsx";
import { SheetsPanel } from "../SheetsPanel.tsx";
import { TagsPanel } from "../TagsPanel.tsx";
import { useShell } from "../shell/context.ts";
import { Drawer } from "../shared/Overlays.tsx";
import { useAlbum } from "../store/media.ts";
import { useStore } from "../store/store.ts";

/** The tools, by name. */
type Tool = "tags" | "faces" | "sheets" | "hosts";

export const ToolsMenu = () => {
  const [open, setOpen] = useState<Tool>();
  const [menu, setMenu] = useState(false);
  const { review, tell } = useShell();
  const [, store] = useStore((s) => s.filter);
  const album = useAlbum();
  const folder = album.data?.attached.find((f) => f.state === "connected")?.path;
  const close = (): void => setOpen(undefined);
  const item = (tool: Tool, name: string, disabled = false) => (
    <li>
      <button
        type="button"
        role="menuitem"
        disabled={disabled}
        onClick={() => {
          setMenu(false);
          setOpen(tool);
        }}
      >
        {name}
      </button>
    </li>
  );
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
          {item("tags", "Tags")}
          {item("faces", "Faces")}
          {item("sheets", "Sheets", folder === undefined)}
          {item("hosts", "Hosts")}
        </ul>
      )}
      {open === "tags" && (
        <Drawer label="Tags" onClose={close}>
          <TagsPanel onPreview={review} onSearch={(words) => store.setFilter({ words })} />
        </Drawer>
      )}
      {open === "faces" && (
        <Drawer label="Faces" onClose={close}>
          <FacesPanel onPreview={review} />
        </Drawer>
      )}
      {open === "sheets" && folder !== undefined && (
        <Drawer label="Sheets" onClose={close}>
          <SheetsPanel folder={folder} onPreview={review} />
        </Drawer>
      )}
      {open === "hosts" && <HostDrawer onClose={close} onTell={tell} />}
    </div>
  );
};
