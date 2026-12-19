// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * What the bar along the foot held, now that the window has none. Unsaved edits, Warnings and Tags
 * sit at the foot of the right column; paint's state shows over the pictures; Activity and History
 * open from the top bar. The quick tag keys and paint listen whatever is open, and the cloud edits
 * waiting to be written back are watched always ({@link Keepers}).
 *
 * @module
 */

import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { answer, api } from "../api.ts";
import { useShell } from "../shell/context.ts";
import { useMedia } from "../store/media.ts";
import { useStore } from "../store/store.ts";
import { Tagging, useTagKeys } from "../tags/index.tsx";
import { leafOf } from "../tags/model.ts";
import { useSession } from "../tags/session.ts";
import { ChangesDrawer, useWaiting } from "./Changes.tsx";
import { WarningsDrawer } from "./Warnings.tsx";
import { warningsOf } from "./warnings.ts";
import "./dock.css";

export { HistoryDrawer } from "./History.tsx";
export { JobsDrawer } from "./Jobs.tsx";
export { CloudReview } from "./CloudReview.tsx";

/** The cloud edits waiting, as the one watcher sees them. */
const Waiting = createContext<ReturnType<typeof useWaiting> | undefined>(undefined);

/** Listens for the quick tag keys and paint, and watches the cloud edits waiting, always. */
export const Keepers = ({ children }: { readonly children: ReactNode }) => {
  useTagKeys();
  // Always on, so cloud edits written by the review leave the waiting list whatever is open.
  const waiting = useWaiting();
  return <Waiting.Provider value={waiting}>{children}</Waiting.Provider>;
};

/** The parts at the foot of the right column. */
type Part = "changes" | "warnings" | "tags";

/**
 * Unsaved edits, Warnings and Tags at the foot of the right column: a button for each, with its
 * count, opening its part under them; one open at a time.
 */
export const PendingParts = () => {
  const { cloud } = useShell();
  const waiting = useContext(Waiting) as ReturnType<typeof useWaiting>;
  const [changes] = useStore((s) => s.changes);
  const [album] = useStore((s) => s.album);
  const [open, setOpen] = useState<Part>();
  const media = useMedia();
  const moved = useQuery({
    queryKey: ["moved"],
    queryFn: () => answer(api.history.moved.$get()),
  });
  const groups = useMemo(
    () => warningsOf(media.data, album, moved.data?.lines),
    [media.data, album, moved.data],
  );
  const warnings = groups.reduce((n, g) => n + g.lines.length, 0);
  const part = (id: Part, name: string, count?: number) => (
    <button
      type="button"
      className="pending-button"
      aria-expanded={open === id}
      onClick={() => setOpen(open === id ? undefined : id)}
    >
      {name}
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  );
  return (
    <div className="pending-parts">
      <div className="pending-buttons">
        {part("changes", "Unsaved edits", changes.length)}
        {part("warnings", "Warnings", warnings)}
        {part("tags", "Tags")}
      </div>
      {open === "changes" && (
        <ChangesDrawer
          waiting={waiting}
          onCloud={(preview, sent) => {
            // The review takes over: the part it came from closes.
            setOpen(undefined);
            cloud(preview, sent);
          }}
        />
      )}
      {open === "warnings" && <WarningsDrawer groups={groups} />}
      {open === "tags" && (
        <section className="pending-part" aria-label="Tags">
          <Tagging />
        </section>
      )}
    </div>
  );
};

/** While painting tags: what is painted, and a button to stop. */
export const PaintBar = () => {
  const [painting, session] = useSession((s) => s.painting);
  const [palette] = useSession((s) => s.palette);
  if (!painting) return null;
  return (
    <div className="paint-bar">
      <span className="truncate">
        Painting {palette.length ? palette.map(leafOf).join(", ") : "nothing yet"}
      </span>
      <button type="button" className="btn btn--sm" onClick={() => session.paint(false)}>
        Stop painting <kbd>Esc</kbd>
      </button>
    </div>
  );
};
