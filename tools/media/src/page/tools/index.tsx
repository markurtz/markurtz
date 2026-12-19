// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The Tools menu in the top bar, each tool a side panel: Tags (the library's tag tree), People
 * and releases, Faces and Host upkeep. Settings has its own button in the top bar.
 *
 * @module
 */

import { useState } from "react";
import { useShell } from "../shell/context.ts";
import { SidePanel } from "../shared/Dialog.tsx";
import { MenuButton } from "../shared/Menu.tsx";
import { FacesTool } from "./Faces.tsx";
import { HostsTool } from "./Hosts.tsx";
import { PeopleTool, TagsTool } from "./Tags.tsx";
import "./tools.css";

export { PictureActions } from "./PictureActions.tsx";

/** The tools, in the menu's order, with their names. */
const TOOLS = [
  ["tags", "Tags"],
  ["people", "People and releases"],
  ["faces", "Faces"],
  ["hosts", "Host upkeep"],
] as const;

/** One tool. */
type Tool = (typeof TOOLS)[number][0];

export const ToolsMenu = () => {
  const [open, setOpen] = useState<Tool>();
  const { review } = useShell();
  const close = (): void => setOpen(undefined);
  /** Opens a previewed write in the review, closing the panel it came from. */
  const toReview: typeof review = (preview) => {
    close();
    review(preview);
  };
  const name = TOOLS.find(([id]) => id === open)?.[1] as string;
  return (
    <>
      <MenuButton
        label="Tools"
        align="end"
        width={220}
        items={TOOLS.map(([id, label]) => ({ label, onSelect: () => setOpen(id) }))}
      >
        Tools
      </MenuButton>
      {open !== undefined && (
        <SidePanel label={name} onClose={close}>
          {open === "tags" && <TagsTool onPreview={toReview} />}
          {open === "people" && <PeopleTool />}
          {open === "faces" && <FacesTool onPreview={toReview} />}
          {open === "hosts" && <HostsTool />}
        </SidePanel>
      )}
    </>
  );
};
